// Us > Household > another member: their card (diet, no-eats, allergies), to
// look at; it changes only from their own phone. The owner can remove them, at
// the bottom. Someone who isn't (or is no longer) another member here sends you
// back to Household. Web: web/src/screens/Member.tsx.
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { usePeople } from '@web/lib/people.ts';
import { Button, confirmSheet, Screen } from '@/components/ui.tsx';
import { MemberCard } from '@/features/us/People.tsx';
import { space } from '@/theme/index.tsx';

export default function UsMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { userId, household, refresh } = useSession();
  const router = useRouter();
  const save = useSave();
  // The card comes from the household's members; their chips fill in once loaded.
  const { others } = usePeople();
  const person = others.find((p) => p.userId === id);
  if (!person) return <Redirect href="/us/household" />;

  const remove = async () => {
    if (!(await confirmSheet(t('settings.removeConfirm', { name: person.name }), { confirmLabel: t('settings.remove') }))) return;
    if (!(await save(supabase.rpc('remove_member', { p_user: person.userId })))) return;
    await refresh();
    router.replace('/us/household');
  };

  return (
    <Screen back="/us/household">
      <MemberCard person={person} style={{ marginTop: space(4) }} />
      {household?.owner_id === userId && (
        <Button block variant="danger" onPress={() => void remove()} style={{ marginTop: space(9) }}>{t('settings.remove')}</Button>
      )}
    </Screen>
  );
}
