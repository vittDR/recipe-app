// 04e "Qui mange à la maison ?" (creator, after the invite): who chooses the recipes (members, and
// the invitation sent), who also eats (extra eaters), and the portions
// recipes are worked out for, live.
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { useEaters, usePortionTotal } from '@shared/lib/eaters.ts';
import { Avatar, Icon, List, ListRow, T } from '@/components/ui.tsx';
import { inviteSent } from '@/features/onboarding/invite.ts';
import { useStepProgress } from '@/features/onboarding/setup.ts';
import { Step, StepGroup } from '@/features/onboarding/Step.tsx';
import { EaterList } from '@/features/us/EaterList.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function EatersStep() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { userId, household, members, memberColor } = useSession();
  const router = useRouter();
  const progress = useStepProgress('eaters');
  const { data: eaters } = useEaters();
  const portions = usePortionTotal();

  // An invitation was sent: they'll choose too, so they count before they join. Not sent: just this person.
  const pending = members.length < 2 && inviteSent(household?.id);
  const total = members.length + (pending ? 1 : 0) + (eaters ?? []).reduce((s, e) => s + e.portion, 0);

  return (
    <Step back="/onboarding/invite" progress={progress} overline={household?.name} title={t('eaters.title')}
      action={{ onPress: () => router.push('/onboarding/diet') }}>
      <View style={{ gap: space(6) }}>
        <StepGroup label={t('eaters.choose')}>
          <List>
            {members.map((m) => (
              <ListRow key={m.user_id} icon={<Avatar name={m.profile.first_name} color={memberColor(m.user_id)} />}
                title={m.profile.first_name} meta={m.user_id === userId ? t('app.you') : undefined} />
            ))}
            {pending && (
              <ListRow key="pending" title={t('eaters.invited')} meta={t('eaters.invitedMeta')}
                icon={(
                  <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.iris, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="person" size={16} color={c['iris-strong']} />
                  </View>
                )} />
            )}
          </List>
        </StepGroup>
        <StepGroup label={t('eaters.alsoEat')}>
          <EaterList />
        </StepGroup>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), justifyContent: 'center' }}>
          <Icon name="people" size={16} color={c.muted} />
          <T v="callout" color="muted">{t('eaters.recipesFor', { portions: portions(total) })}</T>
        </View>
      </View>
    </Step>
  );
}
