// The native app's @platform/session: the shared session
// (shared/lib/sessionCore.tsx) with this app's dev sign-in, colours and push.

import type { Session } from '@supabase/supabase-js';
import { useMemo, type ReactNode } from 'react';
import Constants from 'expo-constants';
import { SessionCoreProvider, type SessionOptions } from '@shared/lib/sessionCore.tsx';
import { disablePush } from '@/lib/push';
import { useTheme } from '@/theme/index.tsx';
import { supabase } from './supabase.ts';

export { useSession, type SessionState } from '@shared/lib/sessionContext.ts';

/**
 * In development builds only: signs in with the dev account from
 * scripts/dev-account.sh (mobile/.env.development.local: DEV_EMAIL /
 * DEV_PASSWORD, which app.config.js passes as extra.devAccount in development
 * only; never an EXPO_PUBLIC_ variable, which a bundle would carry), so the
 * app opens straight past sign-in. Signing out leaves you signed out until a reload.
 */
async function devSignIn(): Promise<Session | null> {
  if (!__DEV__) return null;
  const account = Constants.expoConfig?.extra?.devAccount as { email?: string; password?: string } | undefined;
  const { email, password } = account ?? {};
  if (!email || !password) return null;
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
