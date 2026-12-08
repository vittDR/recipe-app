// 03 Account (the web app's screens/onboarding/Account.tsx): e-mail and
// password to create an account, or "Se connecter" for returning users.
// E-mail + password sends no e-mails (Supabase "Confirm email" off).
// `?mode=signin` signs in, `?with=email` is the e-mail sign-up form.
// Apple and Google come in phase 2 (features/onboarding/auth.ts): until a
// provider is listed there, no button shows for it.
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { supabase } from '@platform/supabase';
import { ACCOUNT_FAN } from '@web/lib/onboardingArt.ts';
import { Button, Checkbox, Field, Input, Press, T } from '@/components/ui.tsx';
import { PROVIDERS, signInWithProvider, type Provider } from '@/features/onboarding/auth.ts';
import { Fan } from '@/features/onboarding/Fan.tsx';
import { ErrorText, Step, StepBar } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MIN_PASSWORD = 8;

export default function SignIn() {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string; with?: string }>();
  const signingIn = params.mode === 'signin';
  const withEmail = signingIn || params.with === 'email';
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const oauth = async (provider: Provider) => {
    setError(null);
    if (!(await signInWithProvider(provider))) setError(t('app.error'));
  };

  const submit = async () => {
    setError(null);
    if (!signingIn && password.length < MIN_PASSWORD) {
      setError(t('account.tooShort'));
      return;
    }
    setBusy(true);
    // On success the session changes and the gate moves on.
    if (signingIn) {
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) setError(t('account.wrongPassword'));
    } else {
      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        // handle_new_user() copies first_name onto the profile.
        options: { data: { locale, first_name: firstName.trim() } },
      });
      if (err) {
        setError(/already registered|already exists/i.test(err.message) ? t('account.emailTaken') : err.message);
      } else if (!data.session) {
        setError(data.user?.identities?.length === 0 ? t('account.emailTaken') : t('account.confirmationOn'));
      }
    }
    setBusy(false);
  };

  const providers = PROVIDERS.length > 0 && (
    <View style={{ gap: space(3) }}>
      {PROVIDERS.includes('apple') && (
        <Button block variant="dark" onPress={() => void oauth('apple')}>{t('ob.account.apple')}</Button>
      )}
      {PROVIDERS.includes('google') && (
        <Button block variant="secondary" onPress={() => void oauth('google')}>{t('ob.account.google')}</Button>
      )}
    </View>
  );

  if (withEmail) {
    const ready = !busy && email.includes('@') && !!password && (signingIn || !!firstName.trim());
    return (
      <Step back title={signingIn ? t('account.signInTitle') : t('ob.account.emailTitle')}
        subtitle={signingIn ? t('account.signInSubtitle') : undefined}
        action={{ label: signingIn ? t('account.signIn') : t('account.create'), onPress: () => void submit(), disabled: !ready }}
        footer={(
          <Button block variant="text" onPress={() => router.replace(signingIn ? '/signin?with=email' : '/signin?mode=signin')}>
            {signingIn ? t('account.noAccount') : t('account.haveAccount')}
          </Button>
        )}>
        <View style={{ gap: space(5) }}>
          {signingIn && providers}
          {!signingIn && (
            <Field label={t('account.firstName')}>
              <Input autoComplete="given-name" textContentType="givenName" value={firstName} onChangeText={setFirstName}
                placeholder={t('account.firstNamePlaceholder')} accessibilityLabel={t('account.firstName')} returnKeyType="next" />
            </Field>
          )}
          <Field label={t('account.email')}>
            <Input autoComplete="email" textContentType="emailAddress" keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
              placeholder={t('account.emailPlaceholder')} value={email} onChangeText={setEmail} accessibilityLabel={t('account.email')} />
          </Field>
          <Field label={t('account.password')} hint={signingIn ? undefined : t('account.passwordHint')}>
            <Input secureTextEntry={!show} autoCapitalize="none" autoCorrect={false}
              autoComplete={signingIn ? 'current-password' : 'new-password'} textContentType={signingIn ? 'password' : 'newPassword'}
              value={password} onChangeText={setPassword} accessibilityLabel={t('account.password')}
              returnKeyType="go" onSubmitEditing={() => ready && void submit()} />
          </Field>
          <Press onPress={() => setShow(!show)} accessibilityRole="checkbox" accessibilityState={{ checked: show }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <Checkbox checked={show} onChange={setShow} label={t('account.showPassword')} />
            <T v="callout" color="muted">{t('account.showPassword')}</T>
          </Press>
          {error && <ErrorText>{error}</ErrorText>}
        </View>
      </Step>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(7) }}>
      <StepBar back />
      <Fan art={ACCOUNT_FAN} />
      <T v="title-l" center accessibilityRole="header" style={{ marginBottom: space(6) }}>{t('ob.account.title')}</T>
      <View style={{ gap: space(3) }}>
        {providers}
        <Button block variant="secondary" icon="mail" onPress={() => router.push('/signin?with=email')}>{t('ob.account.email')}</Button>
        {error && <ErrorText>{error}</ErrorText>}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginTop: space(6) }}>
        <T v="callout" color="muted">{t('ob.account.already')} </T>
        <Button variant="text" onPress={() => router.push('/signin?mode=signin')}>{t('ob.account.signIn')}</Button>
      </View>
    </View>
  );
}
