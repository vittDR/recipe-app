// Apple and Google sign-in: phase 2. The account screen (app/signin.tsx)
// shows a button for each provider listed in PROVIDERS, so turning one on is
// listing it here and filling in signInWithProvider (expo-apple-authentication
// or an OAuth flow through expo-web-browser, back by the deep link that
// platform/supabase.ts leaves to this file: detectSessionInUrl is off).
export type Provider = 'apple' | 'google';

/** The providers set up for the native app; none yet. */
export const PROVIDERS: Provider[] = [];

/** Signs in with a provider; true once a session is on its way. */
export async function signInWithProvider(provider: Provider): Promise<boolean> {
  void provider;
  return false;
}
