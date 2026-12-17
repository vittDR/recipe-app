// Deletes the caller's account (Us › Account › Delete account; the App Store
// asks for it). First the household is let go as when leaving
// (prepare_account_deletion: an owner hands it to the member who joined
// first, the last one out deletes it), then the auth user: the profile and
// everything personal (tastes, goals, swipes, ratings, push devices) cascade
// from it. In that order because the household's owner and the decks someone
// started point at the profile and would stop the delete. When that leaves the
// household with nobody, it's deleted, and so are its photos in the photo
// bucket (u/<household>/, the photo-upload function's).
// Body: none. Answers { deleted: true }.

import { json, requireUser, serve, serviceClient } from '../_shared/http.ts';
import { deletePrefix, r2Configured } from '../_shared/r2.ts';

serve(async (req) => {
  // Whoever the token says, with or without a household.
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { userId } = user;
  const admin = serviceClient();

  // Every household they're in (most people: one).
  // Read before anything is deleted: without it, photos of a household left empty would be kept for good.
  const { data: memberships, error: membershipsErr } = await admin.from('household_members').select('household_id').eq('user_id', userId);
  if (membershipsErr) {
    console.error('household_members', membershipsErr.message);
    return json({ error: 'unavailable' }, 503);
  }
  const householdIds = (memberships ?? []).map((m) => m.household_id as string);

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
  // The account is gone either way: a photo left behind is logged, not an error for the person.
  for (const householdId of householdIds) {
    const { data: still, error: stillErr } = await admin.from('households').select('id').eq('id', householdId).maybeSingle();
    if (stillErr) {
      console.error('delete-account: households, photos kept for', householdId, stillErr.message);
      continue;
    }
    if (still) continue;
    if (!r2Configured()) console.error('delete-account: R2 secrets are not set, photos kept for', householdId);
    else {
      try {
        console.log('delete-account: deleted photos', await deletePrefix(`u/${householdId}/`));
      } catch (e) {
        console.error('delete-account: photos', householdId, e instanceof Error ? e.message : e);
      }
    }
  }
  return json({ deleted: true });
}, { methods: ['POST'] });
