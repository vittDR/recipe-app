import '@/platform/intl.ts';
// Root: providers, the onboarding gate, toasts and confirmation sheets.

import 'expo-sqlite/localStorage/install';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Stack as NativeStack, usePathname, useRouter } from 'expo-router';
import { Stack as JSStack } from 'expo-router/js-stack';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, useI18n } from '@platform/i18n';
import { SessionProvider, useSession } from '@platform/session';
import { Button, ConfirmHost, Spinner, T, ToastHost } from '@/components/ui.tsx';
import { ServerBanner, useServerDown } from '@/components/ServerBanner.tsx';
import { gateTarget, sessionUnavailable } from '@/lib/gate.ts';
import { refreshPushToken, watchPushToken } from '@/lib/push';
import { registerServiceWorker } from '@/lib/serviceWorker';
import '@/lib/webStyles';
import { useSharedRecipe } from '@/lib/share.ts';
import { useDevicePlace } from '@shared/lib/region.ts';
import { appPath } from '@shared/lib/text.ts';
import { space, ThemeProvider, useTheme } from '@/theme/index.tsx';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// Web only: installable and offline (src/lib/serviceWorker.web.ts).
registerServiceWorker();

/** Need a session: naming yourself and setting up or joining a household. */
const SIGNED_IN = ['onboarding/profile', 'onboarding/household/index', 'onboarding/household/name'];
/** Need a household: the setup steps. */
const MEMBER = ['onboarding/invite', 'onboarding/eaters', 'onboarding/diet', 'onboarding/no-eat', 'onboarding/weeknight', 'onboarding/goals',
  'onboarding/week', 'onboarding/notifications', 'onboarding/equipment', 'onboarding/pantry', 'onboarding/quiz',
  'onboarding/done'];
/**
 * Onboarding up to the taste quiz is one flow: each screen slides in from the
 * right (and back out). The quiz starts a new one, so it and the last screen fade.
 */
const SLIDE = { animation: 'slide_from_right' } as const;
const FADE = { animation: 'fade' } as const;
const NEW_FLOW = ['onboarding/quiz', 'onboarding/done'];

/**
 * The native stack draws no transitions on the web: there the JS stack does,
 * sliding screens in as on a phone.
 */
const WEB = Platform.OS === 'web';
const Stack = (WEB ? JSStack : NativeStack) as typeof NativeStack;

/** How long the first screen takes to fade in under the splash screen. */
const BOOT_TRANSITION_MS = 350;
/** The longest the splash screen waits for that first screen. */
const BOOT_FALLBACK_MS = 2000;

/** Need onboarding done: the app itself (plus the (tabs) group). */
const ONBOARDED = ['recipes/new', 'recipes/[id]/index', 'recipes/[id]/cook', 'us/profile', 'us/account', 'us/household', 'us/member/[id]', 'us/invite', 'us/goals', 'us/diet',
  'us/preferences', 'us/tastes', 'us/quiz', 'us/equipment', 'us/pantry', 'us/plan', 'us/notifications', 'us/catalog',
  'calendar'];

/** A render error anywhere outside the tabs: a retry screen instead of a blank app (the tabs have their own). */
export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen.tsx';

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
 * Sends people to the first onboarding step they haven't finished (lib/gate.ts
 * has the rules). Signed in but unable to load anything yet (offline start), it
 * offers a retry rather than onboarding; with something loaded before, a failed
 * refresh keeps it.
 */
function Gate() {
  const { c, scheme } = useTheme();
  const { t } = useI18n();
  const session = useSession();
  const unavailable = sessionUnavailable(session);
  const serverDown = useServerDown();
  const [bannerHeight, setBannerHeight] = useState(0);
  const pathname = usePathname();
  const router = useRouter();
  // Signing out from the app: back to the landing page while the screen left
  // still has its data. The protected screens close (and go blank) only after.
  const target = session.leaving ? '/welcome' : gateTarget(session, pathname);

  // While the session loads, the protected screens are closed and Expo Router
  // shows another one: once it's known, go where the app was opened at (a
  // deep link, a notification, or just /), through the gate's rules.
  const opened = useRef(pathname);
  const settled = useRef(false);
  // Where that first move goes, until it lands. A session change before then
  // (offline, the cached session then the failed refresh, a moment apart)
  // would otherwise be judged on the screen shown while loading (/signin) and
  // send the person to / instead of where they opened the app.
  const landing = useRef<string | null>(null);
  // Once that first move has landed. Until then the splash screen stays up
  // (a cover on the web): the screen shown while loading (welcome, sign-in)
  // would otherwise flash before the person's own.
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    // Nothing known yet (loading, or offline with nothing loaded): keep where the app was opened at.
    if (session.loading || unavailable) return;
    if (!settled.current) {
      settled.current = true;
      const first = gateTarget(session, opened.current) ?? opened.current;
      if (first !== pathname) {
        landing.current = first;
        router.replace(first as never);
      } else {
        setLanded(true);
      }
      return;
    }
    if (landing.current) {
      if (landing.current !== pathname) return;
      landing.current = null;
      setLanded(true);
    }
    if (target && target !== pathname) router.replace(target);
  }, [session, unavailable, target, pathname, router]);

  // Ready to show: the first move has landed and its screen has finished
  // fading in (the native stack's transition, under the splash), or there's
  // nothing to land on (offline retry). A move that never reports landing
  // still lets the app show after a moment.
  const [shown, setShown] = useState(false);
  const booted = shown || unavailable;
  useEffect(() => {
    if (booted || session.loading) return;
    const timer = setTimeout(() => setShown(true), landed ? (WEB ? 0 : BOOT_TRANSITION_MS) : BOOT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [booted, landed, session.loading]);
  useEffect(() => {
    if (booted) void SplashScreen.hideAsync().catch(() => undefined);
  }, [booted]);

  const signedIn = !session.loading && !!session.session;
  const member = signedIn && !!session.profile?.first_name && !!session.household;
  const onboarded = member && !!session.profile?.onboarded_at;

  // Keep this phone's push token current once someone is signed in, and claim it again when the system rotates it.
  useEffect(() => {
    if (!signedIn) return;
    void refreshPushToken().catch(() => undefined);
    return watchPushToken();
  }, [signedIn]);

  // The household's time zone and region follow its owner's device.
  useDevicePlace();

  // A link or text shared from another app opens the new-recipe screen.
  useSharedRecipe(onboarded);

  // A tapped notification opens its screen (/, /deck/<id>, /groceries).
  // Not on web: expo-notifications has no notification responses there (and throws).
  useEffect(() => {
    if (!onboarded || Platform.OS === 'web') return;
    const open = (n: Notifications.Notification) => {
      // Only a path in the app: never another site ("//host").
      const url = appPath(n.request.content.data?.url);
      if (url) router.push(url as never);
      Notifications.clearLastNotificationResponse();
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last.notification);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification));
    return () => sub.remove();
  }, [onboarded, router]);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/*
        Screens render only once what they read exists (a session, a household,
        finished onboarding): Stack.Protected holds them back until the
        redirect lands. Where to go is still gateTarget's call (above).

        Web: flex: 1 keeps each card the window's height. A card that fills
        the page otherwise only gets minHeight: 100% (the JS stack's "page"
        mode, which expects the document to scroll), grows to its content,
        and with the body's overflow hidden its ScrollView never scrolls.
      */}
      <Stack screenOptions={WEB
        ? { headerShown: false, animation: 'none', cardStyle: { flex: 1, backgroundColor: c.paper } } as object
        : { headerShown: false, contentStyle: { backgroundColor: c.paper } }}>
        {/*
          Closed once onboarded, so none stays in the history under the app
          (going back from welcome after signing out would open sign-in).
          Welcome takes over as a pop: the screen left slides out to the right.
        */}
        <Stack.Protected guard={!onboarded || session.leaving}>
          <Stack.Screen name="welcome" options={{ ...FADE, animationTypeForReplace: 'pop' }} />
          <Stack.Screen name="install" options={SLIDE} />
          <Stack.Screen name="signin" options={SLIDE} />
        </Stack.Protected>
        <Stack.Screen name="join/index" options={SLIDE} />
        <Stack.Screen name="join/[code]" options={SLIDE} />
        <Stack.Protected guard={signedIn}>
          {SIGNED_IN.map((name) => <Stack.Screen key={name} name={name} options={SLIDE} />)}
        </Stack.Protected>
        <Stack.Protected guard={member}>
          {MEMBER.map((name) => <Stack.Screen key={name} name={name} options={NEW_FLOW.includes(name) ? FADE : SLIDE} />)}
        </Stack.Protected>
        <Stack.Protected guard={onboarded}>
          <Stack.Screen name="(tabs)" options={FADE} />
          {/* On phones the platform's own push; on the web the same slide. */}
          {ONBOARDED.map((name) => <Stack.Screen key={name} name={name} options={WEB ? SLIDE : undefined} />)}
          {/* A price check rises as a sheet over Groceries; its steps slide inside it. */}
          <Stack.Screen name="sighting" options={WEB ? SLIDE : { presentation: 'modal' }} />
        </Stack.Protected>
      </Stack>
      {/* Not when signing out: it would hide the slide back to welcome. */}
      {(!booted || session.loading || (!session.leaving && target && target !== pathname)) && (
        <View style={StyleSheet.absoluteFill}><Spinner full /></View>
      )}
      {unavailable && (
        <View style={{ ...StyleSheet.absoluteFill, backgroundColor: c.paper, alignItems: 'center', justifyContent: 'center', gap: space(4), padding: space(6) }}>
          <T center color="muted">{t(serverDown ? 'app.serverDownStart' : 'app.error')}</T>
          <Button onPress={() => void session.refresh()}>{t('app.retry')}</Button>
        </View>
      )}
      {/* Not over the retry screen above, which says the same. */}
      {!unavailable && <ServerBanner onHeight={setBannerHeight} />}
      <ToastHost offset={unavailable ? 0 : bannerHeight} />
      <ConfirmHost />
    </View>
  );
}
