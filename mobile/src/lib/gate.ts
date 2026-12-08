// Where the onboarding gate sends someone (the web app's router.tsx Gate):
// welcome and sign-in signed out, then a first name if the account came
// without one, a household, and the setup steps until Done stamps
// profiles.onboarded_at. Each state allows the screens around it, so a step
// can save, refresh and move on (or go back) without being bounced mid-way.

const PUBLIC = ['/welcome', '/signin', '/join'];

const startsWithAny = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

export function gateTarget(
  s: { loading: boolean; session: unknown; profile: { first_name: string; onboarded_at: string | null } | null; household: unknown },
  pathname: string,
): string | null {
  if (s.loading) return null;
  if (!s.session) return startsWithAny(pathname, PUBLIC) ? null : '/welcome';
  if (!s.profile?.first_name) return pathname === '/onboarding/profile' ? null : '/onboarding/profile';
  if (!s.household) {
    return startsWithAny(pathname, ['/onboarding/profile', '/onboarding/household', '/join']) ? null : '/onboarding/household';
  }
  if (!s.profile.onboarded_at) {
    // A returning user with a household skips to Ce soir; anyone else finishes setting up.
    return startsWithAny(pathname, ['/onboarding', '/join']) ? null : '/onboarding/diet';
  }
  if (startsWithAny(pathname, ['/welcome', '/signin', '/onboarding', '/join'])) return '/';
  return null;
}
