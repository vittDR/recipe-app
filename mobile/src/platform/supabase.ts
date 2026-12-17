// The Supabase client for the native app: the project in mobile/.env, with the
// session kept in the phone's secure storage (the browser's on the web: authStorage).

import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { watchedFetch } from '@shared/lib/serverStatus.ts';
import { authStorage } from './authStorage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string;

export const supabase = createClient(url, key, {
  // Every reply tells serverStatus whether the server is answering (the banner while it's down).
  global: { fetch: watchedFetch() },
  auth: {
    storage: authStorage,
    persistSession: true,
    autoRefreshToken: true,
    // Apple / Google sign-in come back through a deep link, handled in features/onboarding/auth.ts.
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});

// Refresh the session only while the app is in the foreground (supabase-js
// can't tell on its own outside a browser).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}

// From shared/lib/api.ts; re-exported so callers import them from here.
export { callFunction, must } from '@shared/lib/api.ts';
