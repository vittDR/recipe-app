// 10 Notifications: asks for permission and registers this phone. Left out of
// the steps where push can't work (a simulator, a build without an Expo project
// ID): setup.ts CAN_PUSH.
// The preview banners use the same copy as the real pushes.
import { View } from 'react-native';
import { Button, Icon, T } from '@/components/ui.tsx';
import { inviteSent } from '@/features/onboarding/invite.ts';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';
import { enablePush } from '@/lib/push';
import { useBusy } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { radius, space, useTheme } from '@/theme/index.tsx';

function Banner({ title, time, body, back }: { title: string; time: string; body: string; back?: boolean }) {
  const { c, shadow } = useTheme();
  return (
    <View style={{
      flexDirection: 'row', gap: space(4), padding: space(5), borderRadius: radius.xl, backgroundColor: c.glass,
      boxShadow: shadow.raised, marginHorizontal: back ? space(4) : 0, marginTop: back ? -space(3) : 0, opacity: back ? 0.7 : 1, zIndex: back ? 0 : 1,
    }}>
      <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bowl" size={20} color={c['on-accent']} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(3) }}>
          <T v="callout" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</T>
          <T v="footnote" color="muted">{time}</T>
        </View>
        <T v="callout" color="ink-2">{body}</T>
      </View>
    </View>
  );
}

export default function NotifyStep() {
  const { t } = useI18n();
  const { partners, household } = useSession();
  const setup = useSetup('notifications');
  const { busy, run } = useBusy();
  // On their own, nobody deals a deck for them: the evening reminders instead.
  const solo = !partners.length && !inviteSent(household?.id);
  const partner = partners[0]?.profile.first_name || t('ob.notify.partner');

  const enable = () => run(async () => {
    await enablePush().catch(() => 'off');
    setup.next();
  });

  return (
    <Step back={setup.back} progress={setup} onSkip={setup.next} title={t('ob.notify.title')} subtitle={t(solo ? 'ob.notify.soloSubtitle' : 'ob.notify.subtitle')}
      action={{ label: t('ob.notify.enable'), icon: 'bell', onPress: () => void enable(), disabled: busy }}
      footer={<Button block variant="text" onPress={setup.next}>{t('ob.notify.later')}</Button>}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginTop: space(9) }}>
        <Banner title={solo ? t('ob.notify.soloTitle') : t('ob.notify.promptTitle', { name: partner })} time="17:31" body={t(solo ? 'ob.notify.soloBody' : 'ob.notify.promptBody')} />
        <Banner back title={t(solo ? 'ob.notify.soloLaterTitle' : 'ob.notify.decidedTitle')} time="18:02" body={t(solo ? 'ob.notify.soloLaterBody' : 'ob.notify.decidedBody')} />
      </View>
    </Step>
  );
}
