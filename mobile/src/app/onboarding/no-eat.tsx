// 06 Je ne mange pas: a search, then Allergies and Often skipped as one-tap
// chips (features/us/Allergies.tsx NoEatPicker, shared with Us). Allergies
// are member_allergies, the rest "never" taste rules; both are this person's
// but filter every deck they eat from.
import { useI18n } from '@platform/i18n';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';
import { NoEatPicker } from '@/features/us/Allergies.tsx';

export default function NoEatStep() {
  const { t } = useI18n();
  const setup = useSetup('no-eat');
  return (
    <Step back={setup.back} progress={setup} onSkip={setup.next} title={t('ob.noEat.title')} action={{ onPress: setup.next }}>
      <NoEatPicker />
    </Step>
  );
}
