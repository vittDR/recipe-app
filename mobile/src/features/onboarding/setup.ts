// The native side of onboarding (the web app's lib/onboarding.ts): this
// person's setup steps and how to move on, with Expo Router. The steps
// themselves come from the shared web/src/lib/setup.ts. Notifications are
// skipped until native push lands (phase 2), and there is no install screen:
// the app is installed.
import { useRouter, type Href } from 'expo-router';
import { useSession } from '@platform/session';
import { setupSteps, stepPath, type SetupStep } from '@web/lib/setup.ts';

export { finishOnboarding, stepPath, type SetupStep } from '@web/lib/setup.ts';

/** Native push isn't wired up yet: the notifications step is left out. */
export const CAN_PUSH = false;

/** This person's steps, where `step` sits in them, and how to move on. */
export function useSetup(step: SetupStep) {
  const { userId, household } = useSession();
  const router = useRouter();
  const steps = setupSteps(!!household && household.owner_id === userId, CAN_PUSH);
  const index = Math.max(0, steps.indexOf(step));
  const next = steps[index + 1] ?? 'done';
  return {
    index,
    count: steps.length,
    next: () => router.push(stepPath(next) as Href),
  };
}
