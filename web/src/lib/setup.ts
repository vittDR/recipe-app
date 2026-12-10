// The onboarding setup steps, platform-free (shared with the native app):
// which steps a creator or a joiner gets, their paths, and the last tap that
// ends onboarding. lib/onboarding.ts adds the browser's side (install
// screens, push support).
import { supabase } from '@platform/supabase';

/** The address people copy or open in Safari, and that invite links point to. */
export const APP_HOST = 'dineamite.pages.dev';

export type SetupStep = 'diet' | 'no-eat' | 'weeknight' | 'goals' | 'week' | 'notifications' | 'equipment' | 'pantry' | 'quiz';

/**
 * The setup steps in order. Joiners skip the household settings the creator
 * already chose (weeknight, week, equipment, pantry); notifications need push
 * (the installed web app, or the native app's push). Notifications close the
 * steps under the progress bar; the taste quiz has its own counter.
 */
export function setupSteps(creator: boolean, canPush: boolean): SetupStep[] {
  const all: SetupStep[] = ['diet', 'no-eat', 'weeknight', 'goals', 'week', 'equipment', 'pantry', 'notifications', 'quiz'];
  const household: SetupStep[] = ['weeknight', 'week', 'equipment', 'pantry'];
  return all.filter((s) => (creator || !household.includes(s)) && (canPush || s !== 'notifications'));
}

export const stepPath = (s: SetupStep | 'done') => `/onboarding/${s}`;

/** Every screen under the one progress bar, the household ones included. */
export type HeaderStep = 'profile' | 'household' | 'household/name' | 'invite' | 'eaters' | 'join' | Exclude<SetupStep, 'quiz'>;

/**
 * The screens the progress bar runs over, from Profile to the last step
 * before the quiz: a creator names the household, invites and says who eats;
 * a joiner types a code. Before the household exists, a creator's list.
 */
export function headerSteps(creator: boolean, canPush: boolean): HeaderStep[] {
  const before: HeaderStep[] = creator ? ['profile', 'household', 'household/name', 'invite', 'eaters'] : ['profile', 'household', 'join'];
  return [...before, ...setupSteps(creator, canPush).filter((s): s is Exclude<SetupStep, 'quiz'> => s !== 'quiz')];
}

/** Where a screen sits on the bar: its index out of count (Profile 0, the last step `count`, full; the quiz past it). */
export function headerProgress(step: HeaderStep | 'quiz', creator: boolean, canPush: boolean): { index: number; count: number } {
  const steps = headerSteps(creator, canPush);
  const count = steps.length - 1;
  return { index: step === 'quiz' ? count : Math.max(0, steps.indexOf(step)), count };
}

/**
 * Where a setup step's back button goes: the step before. Diet, the first,
 * goes back to who eats (a creator) or to the first name (a joiner, whose
 * code is spent).
 */
export function previousStep(step: SetupStep, creator: boolean, canPush: boolean): string {
  const steps = setupSteps(creator, canPush);
  const i = steps.indexOf(step);
  if (i > 0) return stepPath(steps[i - 1]);
  return creator ? '/onboarding/eaters' : '/onboarding/profile';
}

/** The last tap of onboarding: from now on the app opens on Ce soir. Resolves with the write's error, for `useSave()`. */
export async function finishOnboarding(userId: string): Promise<{ error: { message: string } | null }> {
  const { error } = await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', userId);
  return { error };
}
