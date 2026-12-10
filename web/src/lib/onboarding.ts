// Onboarding v2 (design/onboarding/HANDOFF.md): which install screen this
// browser gets, and the setup steps for a creator or a joiner.

import { useNavigate } from 'react-router';
import { isStandalone, pushSupported } from './push.ts';
import { useSession } from './session.tsx';
import {
  APP_HOST, finishOnboarding, headerProgress, previousStep, setupSteps as stepsFor, stepPath, type HeaderStep, type SetupStep,
} from './setup.ts';

export { APP_HOST, finishOnboarding, stepPath, type SetupStep };

/** The four install screens: Safari 26+, Safari 18 and older, Chrome on iOS, anything else (sent to Safari). */
export type InstallVariant = 'safari26' | 'safari18' | 'chrome' | 'other';
export const INSTALL_VARIANTS: InstallVariant[] = ['safari26', 'safari18', 'chrome', 'other'];

/** iPhone, iPod, or an iPad (which reports a Mac user agent but has touch). */
export function isIos(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/**
 * Which install screen, or null when there's nothing to install: already
 * opened from the Home Screen, or not on iOS (other platforms aren't designed).
 * Safari is read from its `Version/NN` token, not the iOS number: Safari 26
 * freezes "iPhone OS 18_6".
 */
export function installVariant(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints, standalone = isStandalone()): InstallVariant | null {
  if (standalone || !isIos(ua, touchPoints)) return null;
  if (/CriOS/.test(ua)) return 'chrome';
  if (/FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|WhatsApp|LinkedInApp|Twitter|MicroMessenger|Gmail/.test(ua)) return 'other';
  const version = /Version\/(\d+)/.exec(ua);
  if (/Safari\//.test(ua) && version) return Number(version[1]) >= 26 ? 'safari26' : 'safari18';
  // An in-app web view (no Safari token) can't add to the Home Screen.
  if (!/Safari\//.test(ua)) return 'other';
  return 'safari26';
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
