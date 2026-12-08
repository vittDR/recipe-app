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
    // Apple / Google sign-in come back through a deep link, handled in lib/auth.ts.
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

/**
 * Calls an edge function as the signed-in user; throws with the function's error code.
 * `timeout` (ms) gives up on a stalled request instead of waiting out the platform's limit.
 */
export async function callFunction<T>(name: string, body: Record<string, unknown>, timeout?: number): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body, timeout });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const payload = await ctx.json().catch(() => null);
      if (payload?.error) code = payload.error;
    }
    throw new Error(code);
  }
  return data as T;
}

/** Throws on a Supabase error so callers can use try/catch. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}
