// 01 Landing: the deck swiping by itself, then "Commencer". The app is
// installed, so it goes straight to the account; in the web build, an iPhone
// browser first gets the add-to-Home-Screen step (install.tsx).
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { APP_WORDMARK } from '@shared/brand.ts';
import { Button, T } from '@/components/ui.tsx';
import { LandingDeck } from '@/features/onboarding/LandingDeck.tsx';
import { installVariant } from '@/lib/install.ts';
import { space, useTheme } from '@/theme/index.tsx';

const ICON = require('../../assets/icon.png');

export default function Welcome() {
  const { c } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(4), paddingBottom: insets.bottom + space(6), paddingHorizontal: space(6), overflow: 'hidden' }}>
      {/* The deck takes the room the text below leaves it, scaling down on shorter phones. */}
      <LandingDeck you="V" partner="P" />
      <View style={{ alignItems: 'center', gap: space(4), paddingTop: space(4) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <Image source={ICON} style={{ width: 36, height: 36, borderRadius: 10 }} accessible={false} />
          <T v="title-s" weight="700">{APP_WORDMARK}</T>
        </View>
        <T accessibilityRole="header" center style={{ fontSize: 32, lineHeight: 35, fontWeight: '700', letterSpacing: -0.64 }}>{t('ob.landing.title')}</T>
        <T color="ink-2" center style={{ maxWidth: 320, marginBottom: space(4) }}>{t('ob.landing.subtitle')}</T>
        <Button block onPress={() => router.push(installVariant() ? '/install' : '/signin')}>{t('ob.landing.start')}</Button>
        <Button block variant="text" onPress={() => router.push('/signin?mode=signin')}>{t('ob.landing.haveAccount')}</Button>
      </View>
    </View>
  );
}
