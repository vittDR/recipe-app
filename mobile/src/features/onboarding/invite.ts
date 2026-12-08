// Keeps an invite code across sign-up (a join link may be opened signed out),
// like the web app's lib/invite.ts, in the phone's storage.
const KEY = 'dineamite.invite';

export function rememberInvite(code: string) {
  try {
    localStorage.setItem(KEY, code);
  } catch {
    // storage unavailable
  }
}

export function pendingInviteCode(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearPendingInvite() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage unavailable
  }
}

/** The six characters of a code: capitals and digits without the ones read alike (I, O, 0, 1). */
const ALLOWED = /[A-HJ-NP-Z2-9]/g;
export const CODE_LENGTH = 6;
export const cleanCode = (s: string) => (s.toUpperCase().match(ALLOWED) ?? []).join('').slice(0, CODE_LENGTH);
