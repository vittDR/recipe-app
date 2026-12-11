// The taste profile (the web app's screens/onboarding/TasteProfile.tsx): after
// "Building your profile", before Done. A placeholder for now: its title and Next.
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Button, T } from '@/components/ui.tsx';
import { StepFooter } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function TasteProfileStep() {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(7) }}>
        <T v="title-l" center accessibilityRole="header">{t('quiz.tasteProfile')}</T>
      </View>
      <StepFooter>
        <Button block onPress={() => router.replace('/onboarding/done')}>{t('app.next')}</Button>
      </StepFooter>
    </View>
  );
}
