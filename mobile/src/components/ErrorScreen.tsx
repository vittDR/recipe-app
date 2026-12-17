// What a screen shows when it throws while rendering, instead of a blank app:
// Expo Router renders a route's exported ErrorBoundary in place of the route.
// The root layout's renders outside the providers (they may be what broke), so
// this reads the language and theme itself rather than through their hooks.
// No crash reporting yet: in development the error goes to the console.

import { useEffect } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { detectLocale, translator } from '@platform/i18n';
import { colors, savedThemePref, space } from '@/theme/index.tsx';

export function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  const system = useColorScheme();
  const pref = savedThemePref();
  const c = colors[pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref];
  const { t } = translator(detectLocale());
  useEffect(() => {
    // A throw before the first screen showed would leave the splash screen up.
    void SplashScreen.hideAsync().catch(() => undefined);
    if (__DEV__) console.error(error);
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, alignItems: 'center', justifyContent: 'center', gap: space(5), padding: space(8) }}>
      <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 22, fontWeight: '700', textAlign: 'center' }}>
        {t('crash.title')}
      </Text>
      <Text style={{ color: c.muted, fontSize: 16, lineHeight: 22, textAlign: 'center', maxWidth: 360 }}>{t('crash.body')}</Text>
      <Pressable accessibilityRole="button" onPress={() => void retry()}
        style={({ pressed }) => ({
          backgroundColor: c['accent-button'], opacity: pressed ? 0.8 : 1,
          borderRadius: 999, paddingVertical: space(4), paddingHorizontal: space(8), minHeight: 48, justifyContent: 'center',
        })}>
        <Text style={{ color: c['on-accent'], fontSize: 17, fontWeight: '600' }}>{t('app.retry')}</Text>
      </Pressable>
    </View>
  );
}
