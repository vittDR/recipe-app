// Where the onboarding gate sends someone, shared by both apps (the web
// router's Gate, the native root layout; the native rules were the
// reference): welcome and sign-in signed out, then a first name if the
// account came without one, a household, and the setup steps until Done
// stamps profiles.onboarded_at. Each state allows the screens around it, so
// a step can save, refresh and move on (or go back) without being bounced
// mid-way.

export interface GateSession {
  loading: boolean;
  session: unknown;
  profile: { first_name: string; onboarded_at: string | null } | null;
  household: unknown;
  error: string | null;
}

/** The native app's signed-out screens; the web app adds /install. */
export const PUBLIC_PATHS = ['/welcome', '/signin', '/join'];

const startsWithAny = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Signed in, but the session couldn't load and nothing was loaded before
 * (offline start): not a reason to onboard again. Show a retry instead.
 */
export function sessionUnavailable(s: GateSession): boolean {
  return !s.loading && !!s.session && !!s.error && !s.profile;
}

export function gateTarget(s: GateSession, pathname: string, publicPaths: string[] = PUBLIC_PATHS): string | null {
  if (s.loading || sessionUnavailable(s)) return null;
  if (!s.session) return startsWithAny(pathname, publicPaths) ? null : '/welcome';
  if (!s.profile?.first_name) return pathname === '/onboarding/profile' ? null : '/onboarding/profile';
  if (!s.household) {
    return startsWithAny(pathname, ['/onboarding/profile', '/onboarding/household', '/join']) ? null : '/onboarding/household';
  }
  if (!s.profile.onboarded_at) {
    // A returning user with a household skips to Ce soir; anyone else finishes setting up.
    return startsWithAny(pathname, ['/onboarding', '/join']) ? null : '/onboarding/diet';
  }
  if (startsWithAny(pathname, [...publicPaths, '/onboarding'])) return '/';
  return null;
}
