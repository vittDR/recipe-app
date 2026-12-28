// 04c Invite (creator): a 10-character code, valid 48 h, single use, shared with
// the share sheet or copied. Also Us > Invite someone (`editing`).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { APP_HOST } from '@shared/lib/setup.ts';
import { Avatar, Button, Card, T, toast } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';
import { CodeBoxes } from './CodeBoxes.tsx';
import { formatCode, markInviteSent } from './invite.ts';
import { useStepProgress } from './setup.ts';
import { ErrorText, Step } from './Step.tsx';

/** Where invite links point: the site, whose /join/CODE opens the app or the site. */
const ORIGIN = (process.env.EXPO_PUBLIC_WEB_ORIGIN ?? `https://${APP_HOST}`).replace(/\/$/, '');

export function InviteScreen({ editing }: { editing?: boolean }) {
  const { t } = useI18n();
  const { household, partners, memberColor } = useSession();
  const router = useRouter();
  const progress = useStepProgress('invite');
  const [invite, setInvite] = useState<{ code: string; expires_at: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const newCode = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('create_invite');
    if (err) setError(t('app.error'));
    else setInvite((data as { code: string; expires_at: string }[])[0]);
  }, [t]);

  // One code per visit: StrictMode's second effect run (or a language change)
  // must not create another.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void newCode();
  }, [newCode]);

  const link = invite ? `${ORIGIN}/join/${invite.code}` : '';
  const share = async () => {
    if (!invite) return;
    // Closed without sharing: iOS says so, a browser rejects, Android can't tell.
    const sent = await Share.share({ title: t('app.name'), message: t('invite.shareText', { link, code: formatCode(invite.code) }) }).then((r) => r?.action !== Share.dismissedAction, () => false);
    if (household && sent) markInviteSent(household.id);
  };
  const copy = async () => {
    if (!invite) return;
    await Clipboard.setStringAsync(formatCode(invite.code)).catch(() => undefined);
    if (household) markInviteSent(household.id);
    toast(t('invite.copied'));
  };

  const joined = partners[partners.length - 1];
  const code = invite?.code ?? '';

  return (
    <Step back={editing ? true : '/onboarding/household/name'} progress={editing ? undefined : progress} overline={household?.name} title={editing ? t('settings.invite') : t('invite.title')}
      subtitle={editing ? t('invite.subtitle') : `${t('invite.subtitle')} ${t('invite.justYou')}`}
      action={{ label: editing ? t('app.done') : undefined, onPress: () => (editing ? router.back() : router.push('/onboarding/eaters')) }}>
      <View style={{ gap: space(5) }}>
        <View accessible accessibilityLabel={code.split('').join(' ')} accessibilityLiveRegion="polite" style={{ gap: space(3), alignItems: 'center' }}>
          <CodeBoxes code={code} />
          <T v="footnote" color="muted">{t('invite.rule')}</T>
        </View>
        <Button block variant="secondary" icon="link" onPress={() => void share()} disabled={!invite}>{t('invite.share')}</Button>
        <Button block variant="text" icon="copy" onPress={() => void copy()} disabled={!invite}>{t('invite.copy')}</Button>
        {editing && <Button block variant="text" onPress={() => void newCode()}>{t('invite.newCode')}</Button>}
        {error && <ErrorText>{error}</ErrorText>}
        {joined && (
          <Card tone="sage" style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <Avatar name={joined.profile.first_name} color={memberColor(joined.user_id)} />
            <T color="sage-strong" weight="600">{t('invite.joined', { name: joined.profile.first_name })}</T>
          </Card>
        )}
      </View>
    </Step>
  );
}
