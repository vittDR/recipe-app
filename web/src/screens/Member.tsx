// Us > Household > another member: their card (diet, no-eats, allergies), to
// look at; it changes only from their own account. The owner can remove them,
// at the bottom. Someone who isn't (or is no longer) another member here sends
// you back to Household.
import { Navigate, useNavigate, useParams } from 'react-router';
import { MemberCard } from '../components/People.tsx';
import { Button, confirmSheet, Screen } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { useSave } from '../lib/hooks.ts';
import { usePeople } from '../lib/people.ts';
import { useSession } from '../lib/session.tsx';
import { supabase } from '../lib/supabase.ts';

export function MemberScreen() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const { userId, household, refresh } = useSession();
  const navigate = useNavigate();
  const save = useSave();
  // The card comes from the household's members; their chips fill in once loaded.
  const { others } = usePeople();
  const person = others.find((p) => p.userId === id);
  if (!person) return <Navigate to="/us/household" replace />;

  const remove = async () => {
    if (!(await confirmSheet(t('settings.removeConfirm', { name: person.name }), { confirmLabel: t('settings.remove') }))) return;
    if (!(await save(supabase.rpc('remove_member', { p_user: person.userId })))) return;
    await refresh();
    navigate('/us/household', { replace: true });
  };

  return (
    <Screen back="/us/household">
      <MemberCard person={person} className="person-card-page" />
      {household?.owner_id === userId && (
        <Button block variant="danger" className="mt-8" onClick={() => void remove()}>{t('settings.remove')}</Button>
      )}
    </Screen>
  );
}
