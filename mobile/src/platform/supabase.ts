// The Supabase client for the native app: the same project as the web app
// (mobile/.env), with the session kept in the phone's storage.

import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string;

export const supabase = createClient(url, key, {
  auth: {
    storage: localStorage,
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

// Shared with the other app; re-exported so callers import them from here.
export { callFunction, must } from '@web/lib/api.ts';
