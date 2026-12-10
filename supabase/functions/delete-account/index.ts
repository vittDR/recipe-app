// Deletes the caller's account (Us › Account › Delete account; the App Store
// asks for it). First the household is let go as when leaving
// (prepare_account_deletion: an owner hands it to the member who joined
// first, the last one out deletes it), then the auth user: the profile and
// everything personal (tastes, goals, swipes, ratings, push devices) cascade
// from it. In that order because the household's owner and the decks someone
// started point at the profile and would stop the delete.
// Body: none. Answers { deleted: true }.

import { corsHeaders, json, serviceClient } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const admin = serviceClient();

  // Whoever the token says, checked by Auth (not only decoded), with or without a household.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'not_authenticated' }, 401);
  const { data: auth, error } = await admin.auth.getUser(token);
  if (error || !auth.user) return json({ error: 'not_authenticated' }, 401);
  const userId = auth.user.id;

  const { error: cleanup } = await admin.rpc('prepare_account_deletion', { p_user: userId });
  if (cleanup) {
    console.error('prepare_account_deletion', cleanup.message);
    return json({ error: 'cleanup_failed' }, 500);
  }
  const { error: deleted } = await admin.auth.admin.deleteUser(userId);
  if (deleted) {
    console.error('deleteUser', deleted.message);
    return json({ error: 'delete_failed' }, 500);
  }
  return json({ deleted: true });
});
