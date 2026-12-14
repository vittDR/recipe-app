// Onboarding v2 (design/onboarding/HANDOFF.md): which install screen this
// browser gets, and the setup steps for a creator or a joiner.

import { useNavigate } from 'react-router';
import { INSTALL_VARIANTS, installVariant as variantFor, type InstallVariant } from './install.ts';
import { isStandalone, pushSupported } from './push.ts';
import { useSession } from './session.tsx';
import {
  APP_HOST, finishOnboarding, headerProgress, previousStep, setupSteps as stepsFor, stepPath, type HeaderStep, type SetupStep,
} from './setup.ts';

export { APP_HOST, finishOnboarding, INSTALL_VARIANTS, stepPath, type InstallVariant, type SetupStep };

/** Which install screen this browser gets (lib/install.ts), or null when there's nothing to install. */
export function installVariant(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints, standalone = isStandalone()): InstallVariant | null {
  return variantFor(ua, touchPoints, standalone);
}

/** The setup steps in order (lib/setup.ts); notifications only where this browser can push. */
export function setupSteps(creator: boolean, canPush = pushSupported()): SetupStep[] {
  return stepsFor(creator, canPush);
}

/** Whether this person is setting up the household (or will: no household yet). */
function useCreator() {
  const { userId, household } = useSession();
  return !household || household.owner_id === userId;
}

/** Where a screen before the setup steps sits on the progress bar. */
export function useStepProgress(step: HeaderStep) {
  return headerProgress(step, useCreator(), pushSupported());
}

/**
 * This person's steps: where `step` sits on the progress bar (index, count),
 * where back goes, and how to move on.
 */
export function useSetup(step: SetupStep) {
  const creator = useCreator();
  const navigate = useNavigate();
  const steps = setupSteps(creator);
  const next = steps[steps.indexOf(step) + 1] ?? 'done';
  return {
    ...headerProgress(step, creator, pushSupported()),
    back: previousStep(step, creator, pushSupported()),
    next: () => navigate(stepPath(next)),
  };
}
