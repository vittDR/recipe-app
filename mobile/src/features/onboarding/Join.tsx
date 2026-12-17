// 04d Join (joiner): ten boxes in two rows, typing moves on by itself;
// "Rejoindre" once all ten are in. A link /join/CODE fills them. Signed out, the
// code is kept for after the account. redeem_invite() answers null for a code
// that is wrong, expired or used (the failed try is counted: 10 an hour, then
// 'too_many_attempts').
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { space } from '@/theme/index.tsx';
import { CodeBoxes } from './CodeBoxes.tsx';
import { cleanCode, clearPendingInvite, CODE_LENGTH, rememberInvite } from './invite.ts';
import { useStepProgress } from './setup.ts';
import { ErrorText, Step } from './Step.tsx';

export function JoinScreen({ initialCode }: { initialCode?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { session, household, refresh } = useSession();
  const progress = useStepProgress('join');
  const [code, setCode] = useState(cleanCode(initialCode ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!session && code.length === CODE_LENGTH) rememberInvite(code);
  }, [session, code]);

  if (!session) return <Redirect href="/welcome" />;
  if (household) return <Redirect href="/" />;

  const join = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('redeem_invite', { p_code: code });
    setBusy(false);
    if (err || !data) {
      // Expired, already used or mistyped all read the same to the server.
      const why = err?.message ?? '';
      setError(why.includes('already_in_household') ? t('join.alreadyIn')
        : why.includes('too_many_attempts') ? t('join.tooMany') : t('join.invalid'));
      return;
    }
    clearPendingInvite();
    await refresh();
    router.replace('/onboarding/diet');
  };

  // One real input over the boxes: paste, autofill and the keyboard all just work.
  return (
    <Step back="/onboarding/household" progress={progress} title={t('join.title')} subtitle={t('join.subtitle')}
      action={{ label: t('join.confirmShort'), onPress: () => void join(), disabled: busy || code.length < CODE_LENGTH }}>
      <View style={{ gap: space(4) }}>
        <Pressable onPress={() => input.current?.focus()} accessible={false}>
          <CodeBoxes code={code} current={Math.min(code.length, CODE_LENGTH - 1)} error={!!error} />
          <TextInput ref={input} value={code} autoFocus autoComplete="one-time-code" textContentType="oneTimeCode"
            autoCapitalize="characters" autoCorrect={false} spellCheck={false} maxLength={CODE_LENGTH * 2} accessibilityLabel={t('join.code')}
            caretHidden contextMenuHidden={false} returnKeyType="join"
            onSubmitEditing={() => code.length === CODE_LENGTH && !busy && void join()}
            onChangeText={(v) => { setCode(cleanCode(v)); setError(null); }}
            style={{ ...StyleSheet.absoluteFill, opacity: 0.02, color: 'transparent' }} />
        </Pressable>
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Step>
  );
}
