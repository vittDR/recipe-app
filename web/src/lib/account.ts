// Us › Account, shared with the native app: a new password, and deleting the
// account (the delete-account function: the household passes to the member
// who joined first, or goes with you if you're alone).
import { callFunction, supabase } from '@platform/supabase';

/** What Supabase Auth accepts, and what the sheet's live check shows. */
export const PASSWORD_MIN = 8;

/** Null when saved, else the error to show under the field. */
export async function changePassword(password: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ password });
  return error ? error.message : null;
}

/** Deletes the signed-in account; throws with the function's error code. */
export async function deleteAccount(): Promise<void> {
  await callFunction('delete-account', {});
}
