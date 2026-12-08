// Root: providers, the onboarding gate, toasts and confirmation sheets.

import 'expo-sqlite/localStorage/install';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@platform/i18n';
import { SessionProvider, useSession } from '@platform/session';
import { ConfirmHost, Spinner, ToastHost } from '@/components/ui.tsx';
import { gateTarget } from '@/lib/gate.ts';
import { refreshPushToken } from '@/lib/push.ts';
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

  // Keep this phone's push token current once someone is signed in.
  const signedIn = !!session.userId;
  useEffect(() => {
    if (signedIn) void refreshPushToken().catch(() => undefined);
  }, [signedIn]);

  // A tapped notification opens its screen (the same paths as the web app's: /, /deck/<id>, /groceries).
  const ready = !session.loading && !!session.profile?.onboarded_at;
  useEffect(() => {
    if (!ready) return;
    const open = (n: Notifications.Notification) => {
      const url = n.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
      Notifications.clearLastNotificationResponse();
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last.notification);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification));
    return () => sub.remove();
  }, [ready, router]);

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
