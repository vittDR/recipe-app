// Us > Profile settings: language, light / dark / automatic (per device), a
// new password, and signing out.
import { useState } from 'react';
import { View } from 'react-native';
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { Button, Field, Input, Screen, Section, Segmented, toast } from '@/components/ui.tsx';
import { ErrorText } from '@/features/onboarding/Step.tsx';
import { space, THEMES, useTheme, type ThemePref } from '@/theme/index.tsx';

export default function UsProfile() {
  const { t, locale, setLocale } = useI18n();
  const { pref, setPref } = useTheme();
  const { signOut } = useSession();
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const changePassword = async () => {
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError(t('account.tooShort'));
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPasswordError(error.message);
      return;
    }
    setNewPassword('');
    toast(t('us.passwordChanged'));
  };

  return (
    <Screen back="/us" title={t('profile.title')}>
      <Section label={t('account.language')}>
        <Segmented<Locale> label={t('account.language')} value={locale} onChange={setLocale}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
      </Section>

      <Section label={t('profile.appearance')} hint={t('profile.appearanceHint')}>
        <Segmented<ThemePref> label={t('profile.appearance')} value={pref} onChange={setPref}
          options={THEMES.map((v) => ({ value: v, label: t(`profile.themes.${v}`) }))} />
      </Section>

      <Section label={t('us.changePassword')}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(3) }}>
          <View style={{ flex: 1 }}>
            <Field label={t('us.newPassword')}>
              <Input secureTextEntry autoComplete="new-password" textContentType="newPassword" autoCapitalize="none" autoCorrect={false}
                value={newPassword} onChangeText={setNewPassword} accessibilityLabel={t('us.newPassword')}
                returnKeyType="done" onSubmitEditing={() => newPassword && void changePassword()} />
            </Field>
          </View>
          <Button small variant="secondary" disabled={!newPassword} onPress={() => void changePassword()} style={{ minHeight: 50 }}>
            {t('app.save')}
          </Button>
        </View>
        {passwordError && <View style={{ marginTop: space(3) }}><ErrorText>{passwordError}</ErrorText></View>}
      </Section>

      <Button variant="text" onPress={() => void signOut()} style={{ alignSelf: 'center', marginTop: space(9) }}>{t('us.signOut')}</Button>
    </Screen>
  );
}
