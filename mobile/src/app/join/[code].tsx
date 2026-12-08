import { useLocalSearchParams } from 'expo-router';
import { JoinScreen } from '@/features/onboarding/Join.tsx';

/** 04d Join from a link (/join/CODE): the boxes come filled. */
export default function JoinWithCode() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  return <JoinScreen initialCode={typeof code === 'string' ? code : undefined} />;
}
