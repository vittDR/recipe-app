// 04a Household: create one (then name it and invite) or join with a code.
import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { Icon, List, ListRow } from '@/components/ui.tsx';
import { pendingInviteCode } from '@/features/onboarding/invite.ts';
import { useStepProgress } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function HouseholdStep() {
  const { t } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const progress = useStepProgress('household');
  // Opened from an invite link: straight to joining with that code.
  useEffect(() => {
    const code = pendingInviteCode();
    if (code) router.replace(`/join/${code}`);
  }, [router]);

  return (
    <Step back="/onboarding/profile" progress={progress} title={t('household.title')} subtitle={t('household.subtitle')}>
      <View style={{ gap: space(3) }}>
        <List>
          <ListRow tile="accent" icon={<Icon name="home" size={20} color={c['accent-text']} />} chevron
            title={t('household.createRow')} meta={t('household.createMeta')} onPress={() => router.push('/onboarding/household/name')} />
        </List>
        <List>
          <ListRow tile="iris" icon={<Icon name="people" size={20} color={c['iris-strong']} />} chevron
            title={t('household.joinRow')} meta={t('household.joinMeta')} onPress={() => router.push('/join')} />
        </List>
      </View>
    </Step>
  );
}
