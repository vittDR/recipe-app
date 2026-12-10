// The native app's @platform/session: the session shared with the web app
// (web/src/lib/sessionCore.tsx) with this app's dev sign-in, colours and push.

import type { Session } from '@supabase/supabase-js';
import { useMemo, type ReactNode } from 'react';
import { SessionCoreProvider, type SessionOptions } from '@web/lib/sessionCore.tsx';
import { disablePush } from '@/lib/push.ts';
import { useTheme } from '@/theme/index.tsx';
import { supabase } from './supabase.ts';

export { useSession, type SessionState } from '@web/lib/sessionContext.ts';

/**
 * In development builds only: signs in with the dev account from
 * scripts/dev-account.sh (copied to mobile/.env.development.local as
 * EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_PASSWORD), so the app opens
 * straight past sign-in. Signing out leaves you signed out until a reload.
 */
async function devSignIn(): Promise<Session | null> {
  const email = process.env.EXPO_PUBLIC_DEV_EMAIL;
  const password = process.env.EXPO_PUBLIC_DEV_PASSWORD;
  if (!__DEV__ || !email || !password) return null;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) console.warn(`Dev sign-in as ${email} failed: ${error.message}. Run scripts/dev-account.sh.`);
  return data.session;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const options = useMemo<SessionOptions>(() => ({
    devSignIn,
    colors: { muted: c.muted, me: c['person-1'], partner: c.iris },
    // This phone stops getting the account's pushes (needs the session for RLS).
    beforeSignOut: disablePush,
  }), [c]);
  return <SessionCoreProvider options={options}>{children}</SessionCoreProvider>;
}
