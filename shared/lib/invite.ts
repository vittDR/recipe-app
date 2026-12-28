// Keeps an invite code across sign-up (a join link may be opened signed out),
// and the code's format. Kept in local storage, so it also survives the app
// or the browser tab being closed while the account is created; Join clears it.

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

const SENT_KEY = 'dineamite.invite-sent';

/** This household's code was shared or copied: someone is expected (the "Who eats at home?" step counts them). */
export function markInviteSent(householdId: string) {
  writeLocal(SENT_KEY, householdId);
}

export const inviteSent = (householdId: string | undefined): boolean => !!householdId && readLocal(SENT_KEY) === householdId;

/**
 * An invite code: ten characters from the 31 that can't be read alike (no I,
 * L, O, 0 or 1), as random_invite_code() makes them (about 50 bits), shown and
 * shared in two groups of five ("ABCDE-FGHJK"). Typed or pasted, anything else
 * (spaces, the dash, lower case) is dropped.
 */
const ALLOWED = /[A-HJKMNP-Z2-9]/g;
export const CODE_LENGTH = 10;
export const CODE_GROUP = 5;
export const cleanCode = (s: string) => (s.toUpperCase().match(ALLOWED) ?? []).join('').slice(0, CODE_LENGTH);
/**
 * Whether a typed code can be sent: ten characters, or six, the length codes
 * had before 17 December 2026 (they live 48 hours; drop this after that).
 */
export const isCompleteCode = (code: string) => code.length === CODE_LENGTH || code.length === 6;
/** "ABCDEFGHJK" as people read it: "ABCDE-FGHJK". */
export const formatCode = (code: string) => (code.match(new RegExp(`.{1,${CODE_GROUP}}`, 'g')) ?? []).join('-');
