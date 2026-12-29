// The session's shape and hook (lib/sessionCore.tsx provides it).

import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';
import type { Locale } from '../i18n/core.ts';
import type { Household, Member, MemberGoals, Profile } from './types.ts';

export interface SessionState {
  loading: boolean;
  session: Session | null;
  userId: string | null;
  profile: Profile | null;
  household: Household | null;
  members: Member[];
  goals: MemberGoals | null;
  /** Edits the shared catalogue (public.app_admins). */
  isCatalogAdmin: boolean;
  /**
   * The last load failed (offline, mostly). What was loaded before for this
   * person is kept; when nothing was, profile and household are null and
   * the gate shows a retry instead of onboarding.
   */
  error: string | null;
  /** Other members of the household. */
  partners: Member[];
  refresh: () => Promise<void>;
  /**
   * Signs out; resolves to false when it didn't go through (offline). `slide`:
   * from inside the app, the gate first slides back to the landing page
   * (`leaving`), and what the session holds is dropped once it's there.
   */
  signOut: (options?: { slide?: boolean }) => Promise<boolean>;
  /** Signed out, with the slide back to the landing page still running. */
  leaving: boolean;
  /**
   * Saves the language the person picked in settings on their profile (pushes
   * are written in it). Only then: each device keeps its own language, and two
   * devices in different languages don't overwrite it in turn on every start.
   */
  saveLocale: (locale: Locale) => Promise<void>;
  memberName: (userId: string | null | undefined) => string;
  memberColor: (userId: string | null | undefined) => string;
  /** A member as avatars draw them: id, first name and colour. */
  memberPerson: (userId: string) => { id: string; name: string; color: string };
}

export const SessionContext = createContext<SessionState | null>(null);

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}
