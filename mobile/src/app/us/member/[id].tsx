// Us > Household > another member: their card (diet, no-eats, allergies),
// to look at. It changes only from their own phone.
import { useLocalSearchParams } from 'expo-router';
import { usePeople } from '@web/lib/people.ts';
import { Screen, Spinner } from '@/components/ui.tsx';
import { MemberCard } from '@/features/us/People.tsx';
import { space } from '@/theme/index.tsx';

export default function UsMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { others, loading } = usePeople();
  const person = others.find((p) => p.userId === id);
  return (
    <Screen back="/us/household">
      {loading ? <Spinner /> : person && <MemberCard person={person} style={{ marginTop: space(4) }} />}
    </Screen>
  );
}
