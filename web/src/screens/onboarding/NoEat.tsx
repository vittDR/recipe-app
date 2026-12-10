// 06 Je ne mange pas: a search, then Allergies and Often skipped as one-tap
// chips (components/Allergies.tsx NoEatPicker, shared with Us). Allergies
// are member_allergies, the rest "never" taste rules; both are this person's
// but filter every deck they eat from.
import { NoEatPicker } from '../../components/Allergies.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSetup } from '../../lib/onboarding.ts';
import { Step } from './Step.tsx';

export function NoEatScreen() {
  const { t } = useI18n();
  const setup = useSetup('no-eat');
  return (
    <Step back={setup.back} progress={setup} onSkip={setup.next} title={t('ob.noEat.title')} action={{ onClick: setup.next }}>
      <NoEatPicker />
    </Step>
  );
}
