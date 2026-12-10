// Keeps an invite code across sign-up (a join link may be opened signed out),
// and the code's format. Shared by both apps (the native app's version was
// the reference: kept in local storage, so it also survives the app or the
// browser tab being closed while the account is created; Join clears it).

import { readLocal, removeLocal, writeLocal } from './storage.ts';

const KEY = 'dineamite.invite';

export function rememberInvite(code: string) {
  writeLocal(KEY, code);
}

export function pendingInviteCode(): string | null {
  return readLocal(KEY);
}

export function clearPendingInvite() {
  removeLocal(KEY);
}

/** The six characters of a code: capitals and digits without the ones read alike (I, O, 0, 1). */
const ALLOWED = /[A-HJ-NP-Z2-9]/g;
export const CODE_LENGTH = 6;
export const cleanCode = (s: string) => (s.toUpperCase().match(ALLOWED) ?? []).join('').slice(0, CODE_LENGTH);
