// Root: providers, the onboarding gate, toasts and confirmation sheets.

import 'expo-sqlite/localStorage/install';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@platform/i18n';
import { SessionProvider, useSession } from '@platform/session';
import { ConfirmHost, Spinner, ToastHost } from '@/components/ui.tsx';
import { gateTarget } from '@/lib/gate.ts';
import { ThemeProvider, useTheme } from '@/theme/index.tsx';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <I18nProvider>
            <SessionProvider>
              <Gate />
            </SessionProvider>
          </I18nProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Sends people to the first onboarding step they haven't finished, like the
 * web app's router Gate (lib/gate.ts has the rules).
 */
function Gate() {
  const { c, scheme } = useTheme();
  const session = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const target = gateTarget(session, pathname);

  useEffect(() => {
    if (!session.loading) void SplashScreen.hideAsync().catch(() => undefined);
  }, [session.loading]);

  useEffect(() => {
    if (target && target !== pathname) router.replace(target);
  }, [target, pathname, router]);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.paper } }}>
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
      </Stack>
      {(session.loading || (target && target !== pathname)) && (
        <View style={{ position: 'absolute', inset: 0 }}><Spinner full /></View>
      )}
      <ToastHost />
      <ConfirmHost />
    </View>
  );
}
