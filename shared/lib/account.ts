// Us › Account, shared with the native app: a new password (after the current one), and deleting the
// account (the delete-account function: the household passes to the member
// who joined first, or goes with you if you're alone).
import { callFunction, supabase } from '@platform/supabase';

/** The shortest password: what Supabase Auth accepts, and what sign-up and the sheet's live check ask for. */
export const PASSWORD_MIN = 8;

/**
 * Checks the signed-in person's current password (signing in again with it),
 * so a session left open on someone else's phone can't change the password
 * or the email and lock its owner out.
 */
async function reauthenticate(current: string): Promise<boolean> {
  const email = (await supabase.auth.getSession()).data.session?.user.email;
  if (!email || !current) return false;
  const { error } = await supabase.auth.signInWithPassword({ email, password: current });
  return !error;
}

/** 'saved'; 'wrong-current' when `current` isn't the password; else the error to show under the field. */
export async function changePassword(current: string, password: string): Promise<'saved' | 'wrong-current' | { error: string }> {
  if (!(await reauthenticate(current))) return 'wrong-current';
  const { error } = await supabase.auth.updateUser({ password });
  return error ? { error: error.message } : 'saved';
}

/** Deletes the signed-in account; throws with the function's error code. */
export async function deleteAccount(): Promise<void> {
  await callFunction('delete-account', {});
}
