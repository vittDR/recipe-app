import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export const supabase = createClient(url, key, {
  // Apple / Google sign-in (onboarding Account) come back with ?code= (PKCE).
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

// Shared with the other app; re-exported so callers import them from here.
export { callFunction, must } from './api.ts';
