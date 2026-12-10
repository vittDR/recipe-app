// The native side of onboarding (the web app's lib/onboarding.ts): this
// person's setup steps and how to move on, with Expo Router. The steps
// themselves come from the shared web/src/lib/setup.ts. Notifications are
// asked only where push works (a real phone, a build with an Expo project ID),
// and there is no install screen: the app is installed.
import { useRouter, type Href } from 'expo-router';
import { useSession } from '@platform/session';
import { headerProgress, previousStep, setupSteps, stepPath, type HeaderStep, type SetupStep } from '@web/lib/setup.ts';
import { pushSupported } from '@/lib/push.ts';

export { finishOnboarding, stepPath, type SetupStep } from '@web/lib/setup.ts';

/** Whether this phone can get pushes; the notifications step is left out otherwise. */
export const CAN_PUSH = pushSupported();

/** Whether this person is setting up the household (or will: no household yet). */
function useCreator() {
  const { userId, household } = useSession();
  return !household || household.owner_id === userId;
}

/** Where a screen before the setup steps sits on the progress bar. */
export function useStepProgress(step: HeaderStep) {
  return headerProgress(step, useCreator(), CAN_PUSH);
}

/**
 * This person's steps: where `step` sits on the progress bar (index, count),
 * where back goes, and how to move on.
 */
export function useSetup(step: SetupStep) {
  const creator = useCreator();
  const router = useRouter();
  const steps = setupSteps(creator, CAN_PUSH);
  const next = steps[steps.indexOf(step) + 1] ?? 'done';
  return {
    ...headerProgress(step, creator, CAN_PUSH),
    back: previousStep(step, creator, CAN_PUSH) as Href,
    next: () => router.push(stepPath(next) as Href),
  };
}
