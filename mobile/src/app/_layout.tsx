import '@/platform/intl.ts';
// Root: providers, the onboarding gate, toasts and confirmation sheets.

import 'expo-sqlite/localStorage/install';
import { useEffect, useRef } from 'react';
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
import { useSharedRecipe } from '@/lib/share.ts';
import { ThemeProvider, useTheme } from '@/theme/index.tsx';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Need a session: naming yourself and setting up or joining a household. */
const SIGNED_IN = ['onboarding/profile', 'onboarding/household/index', 'onboarding/household/name'];
/** Need a household: the setup steps. */
const MEMBER = ['onboarding/invite', 'onboarding/eaters', 'onboarding/diet', 'onboarding/no-eat', 'onboarding/weeknight', 'onboarding/goals',
  'onboarding/week', 'onboarding/notifications', 'onboarding/equipment', 'onboarding/pantry', 'onboarding/quiz', 'onboarding/done'];
/** Need onboarding done: the app itself (plus the (tabs) group). */
const ONBOARDED = ['recipes/new', 'recipes/[id]/index', 'recipes/[id]/cook', 'us/profile', 'us/account', 'us/household', 'us/member/[id]', 'us/invite', 'us/goals', 'us/diet',
  'us/preferences', 'us/tastes', 'us/quiz', 'us/equipment', 'us/pantry', 'us/plan', 'us/notifications', 'us/catalog',
  'calendar'];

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

  // While the session loads, the protected screens are closed and Expo Router
  // shows another one: once it's known, go where the app was opened at (a
  // deep link, a notification, or just /), through the gate's rules.
  const opened = useRef(pathname);
  const settled = useRef(false);
  useEffect(() => {
    if (session.loading) return;
    if (!settled.current) {
      settled.current = true;
      const first = gateTarget(session, opened.current) ?? opened.current;
      if (first !== pathname) router.replace(first as never);
      return;
    }
    if (target && target !== pathname) router.replace(target);
  }, [session, target, pathname, router]);

  const signedIn = !session.loading && !!session.session;
  const member = signedIn && !!session.profile?.first_name && !!session.household;
  const onboarded = member && !!session.profile?.onboarded_at;

  // Keep this phone's push token current once someone is signed in.
  useEffect(() => {
    if (signedIn) void refreshPushToken().catch(() => undefined);
  }, [signedIn]);

  // A link or text shared from another app opens the new-recipe screen.
  useSharedRecipe(onboarded);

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
      {/*
        Screens render only once what they read exists (a session, a household,
        finished onboarding): the web app's Gate renders nothing until its
        redirect lands, and Stack.Protected does the same here. Where to go is
        still gateTarget's call (above).
      */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.paper } }}>
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="signin" />
        <Stack.Screen name="join/index" />
        <Stack.Screen name="join/[code]" />
        <Stack.Protected guard={signedIn}>
          {SIGNED_IN.map((name) => <Stack.Screen key={name} name={name} />)}
        </Stack.Protected>
        <Stack.Protected guard={member}>
          {MEMBER.map((name) => <Stack.Screen key={name} name={name} />)}
        </Stack.Protected>
        <Stack.Protected guard={onboarded}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          {ONBOARDED.map((name) => <Stack.Screen key={name} name={name} />)}
        </Stack.Protected>
      </Stack>
      {(session.loading || (target && target !== pathname)) && (
        <View style={{ position: 'absolute', inset: 0 }}><Spinner full /></View>
      )}
      <ToastHost />
      <ConfirmHost />
    </View>
  );
}
