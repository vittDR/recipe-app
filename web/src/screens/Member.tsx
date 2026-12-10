// Us > Household > another member: their card (diet, no-eats, allergies), to
// look at. It changes only from their own account.
import { useParams } from 'react-router';
import { MemberCard } from '../components/People.tsx';
import { Screen, Spinner } from '../components/ui.tsx';
import { usePeople } from '../lib/people.ts';

export function MemberScreen() {
  const { id } = useParams<{ id: string }>();
  const { others, loading } = usePeople();
  const person = others.find((p) => p.userId === id);
  return (
    <Screen back="/us/household">
      {loading ? <Spinner /> : person && <MemberCard person={person} className="person-card-page" />}
    </Screen>
  );
}
