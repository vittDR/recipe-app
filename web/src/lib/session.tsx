// The web app's @platform/session: the shared session (lib/sessionCore.tsx)
// with this app's dev sign-in, colours and push.

import type { Session } from '@supabase/supabase-js';
import type { ReactNode } from 'react';
import { disablePush } from './push.ts';
import { SessionCoreProvider, type SessionOptions } from './sessionCore.tsx';
import { supabase } from './supabase.ts';

export { useSession, type SessionState } from './sessionContext.ts';

/**
 * In `npm run dev` only: signs in with the dev account from
 * scripts/dev-account.sh (web/.env.development.local), so the app opens
 * straight past sign-in. Signing out leaves you signed out until a reload.
 */
async function devSignIn(): Promise<Session | null> {
  const email = import.meta.env.VITE_DEV_EMAIL as string | undefined;
  const password = import.meta.env.VITE_DEV_PASSWORD as string | undefined;
  if (!import.meta.env.DEV || !email || !password) return null;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) console.warn(`Dev sign-in as ${email} failed: ${error.message}. Run scripts/dev-account.sh.`);
  return data.session;
}

const OPTIONS: SessionOptions = {
  devSignIn,
  colors: { muted: 'var(--muted)', me: 'var(--person-1)', partner: 'var(--iris)' },
  // This browser stops getting the account's pushes.
  beforeSignOut: disablePush,
};

export function SessionProvider({ children }: { children: ReactNode }) {
  return <SessionCoreProvider options={OPTIONS}>{children}</SessionCoreProvider>;
}
