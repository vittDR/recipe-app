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
 * (the installed web app, or later the native app's push).
 */
export function setupSteps(creator: boolean, canPush: boolean): SetupStep[] {
  const all: SetupStep[] = ['diet', 'no-eat', 'weeknight', 'goals', 'week', 'notifications', 'equipment', 'pantry', 'quiz'];
  const household: SetupStep[] = ['weeknight', 'week', 'equipment', 'pantry'];
  return all.filter((s) => (creator || !household.includes(s)) && (canPush || s !== 'notifications'));
}

export const stepPath = (s: SetupStep | 'done') => `/onboarding/${s}`;

/** The last tap of onboarding: from now on the app opens on Ce soir. */
export async function finishOnboarding(userId: string) {
  await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', userId);
}
