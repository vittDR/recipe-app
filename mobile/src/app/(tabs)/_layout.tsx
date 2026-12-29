// The four tabs, in a floating bar: Ce soir, Recipes, Groceries, Us (Me for a household of one).
// On iOS 26+ the bar is Liquid Glass, so it follows the user's glass settings
// (Clear / Tinted, Reduce Transparency); elsewhere it's the cards' glass.
// Swiping a deck keeps the bar (deck/[id] lives here).
// A sideways swipe anywhere on a tab moves to the next or previous one.

import { useEffect, useRef, type RefObject } from 'react';
import { usePathname } from 'expo-router';
import { Tabs, type BottomTabBarProps, type BottomTabNavigationOptions } from 'expo-router/tabs';
import { GlassView } from 'expo-glass-effect';
import { Dimensions, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import Reanimated from 'react-native-reanimated';
import { useSolo } from '@shared/lib/eaters.ts';
import { GLASS, TAB_BAR } from '@/components/Frosted.tsx';
import { Icon, type IconName } from '@/components/Icon.tsx';
import { useSlidingThumb } from '@/components/ui.tsx';
import { backToTonight, tabSwitch } from '@/features/tonight/DeckZoom.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

/** A render error in a tab: a retry screen in its place. */
export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen.tsx';

const TABS: { name: string; icon: IconName; label: 'tabs.tonight' | 'tabs.recipes' | 'tabs.groceries' | 'tabs.us' }[] = [
  { name: 'index', icon: 'bowlSteam', label: 'tabs.tonight' },
  { name: 'recipes', icon: 'book', label: 'tabs.recipes' },
  { name: 'groceries', icon: 'basket', label: 'tabs.groceries' },
  { name: 'us', icon: 'people', label: 'tabs.us' },
];

type TabNav = Pick<BottomTabBarProps, 'state' | 'navigateToTab'>;

function TabBar({ state, navigateToTab, navRef }: BottomTabBarProps & { navRef: RefObject<TabNav | null> }) {
  // For TabSwipe, which sits outside the navigator.
  useEffect(() => {
    navRef.current = { state, navigateToTab };
  });
  const { c, shadow, scheme } = useTheme();
  const { t } = useI18n();
  const solo = useSolo();
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  // A deck belongs to Ce soir.
  const active = current?.startsWith('deck') ? 'index' : current;
  const thumb = useSlidingThumb(Math.max(0, TABS.findIndex((tab) => tab.name === active)), TABS.length, 6);
  return (
    <View onLayout={thumb.onLayout} style={{ position: 'absolute', left: space(7), right: space(7), bottom: insets.bottom + TAB_BAR.bottom, flexDirection: 'row', padding: 6, borderRadius: 999, boxShadow: shadow.bar, ...(GLASS ? null : { backgroundColor: c.glass, borderWidth: 0.5, borderColor: c.line }) }}>
      {/* The app's own theme, not the phone's, picks light or dark glass. */}
      {GLASS && <GlassView pointerEvents="none" colorScheme={scheme} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />}
      {/* The soft pill slides to the open tab. */}
      <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', top: 6, left: 6, height: 50, borderRadius: 999, backgroundColor: c['accent-soft'] }, thumb.style]} />
      {TABS.map((tab) => {
        const on = tab.name === active;
        const color = on ? c['accent-text'] : c['ink-2'];
        return (
          <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }}
            onPress={() => {
              const route = state.routes.find((r) => r.name === tab.name);
              if (!route) return;
              // From a deck, Ce soir puts the deck back into its card first (DeckZoom.tsx).
              if (tab.name === 'index' && current?.startsWith('deck')) backToTonight(() => navigateToTab(route.key));
              else navigateToTab(route.key);
            }}
            style={({ pressed }) => ({ flex: 1, height: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: pressed && !on ? c.sunken : undefined, opacity: pressed && on ? 0.7 : 1 })}>
            <Icon name={solo && tab.name === 'us' ? 'person' : tab.icon} color={color} />
            <Text style={[type.tab, { color }]}>{t(solo && tab.name === 'us' ? 'tabs.me' : tab.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** How far (pt) a finger goes sideways before it's a tab swipe: past a grocery row's own swipe (10). */
const SWIPE_START = 30;
/** Let go past this (pt), or flicked faster than FLICK (pt/s), the tab changes. */
const SWIPE_TURN = 80;
const FLICK = 600;

/**
 * Sideways swipes between the tabs. Not on a deck, whose cards swipe. Things
 * that scroll or swipe sideways inside a tab (chip rows, the week strip, a
 * grocery row's swipe to remove) start sooner, so they keep their swipe.
 */
function TabSwipe({ navRef, children }: { navRef: RefObject<TabNav | null>; children: React.ReactNode }) {
  const onDeck = usePathname().startsWith('/deck');
  // Like tapping the tab: the same route, its params kept (Ce soir's ?day=).
  const go = (step: number) => {
    if (!navRef.current) return;
    const { state, navigateToTab } = navRef.current;
    const at = TABS.findIndex((tab) => tab.name === state.routes[state.index]?.name);
    const next = at < 0 ? undefined : TABS[at + step];
    const route = next && state.routes.find((r) => r.name === next.name);
    if (route) navigateToTab(route.key);
  };
  const pan = usePanGesture({
    enabled: !onDeck,
    runOnJS: true,
    activeOffsetX: [-SWIPE_START, SWIPE_START],
    failOffsetY: [-20, 20],
    onDeactivate: (e) => {
      if (e.canceled) return;
      const dx = e.translationX;
      const v = e.velocityX;
      if (dx < 0 && (dx < -SWIPE_TURN || v < -FLICK)) go(1);
      else if (dx > 0 && (dx > SWIPE_TURN || v > FLICK)) go(-1);
    },
  });
  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View style={{ flex: 1 }}>{children}</View>
    </GestureDetector>
  );
}

/**
 * Ce soir and a deck's picks push each other sideways, a full screen's width.
 * Both move: the tabs draw the screen that is leaving under the other one, so
 * it couldn't slide away over it.
 */
const SLIDE: BottomTabNavigationOptions = {
  animation: 'shift',
  transitionSpec: { animation: 'timing', config: { duration: 280, easing: Easing.out(Easing.cubic) } },
  sceneStyleInterpolator: ({ current }) => {
    const { width } = Dimensions.get('window');
    return { sceneStyle: { transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-width, 0, width] }) }] } };
  },
};

/** The switch under way (DeckZoom.tsx), else `usual`. */
const switchOptions = (usual: BottomTabNavigationOptions): BottomTabNavigationOptions => {
  const how = tabSwitch();
  return how === 'slide' ? SLIDE : how === 'fade' ? { animation: 'fade' } : usual;
};

export default function TabsLayout() {
  const { c } = useTheme();
  const navRef = useRef<TabNav>(null);
  return (
    <TabSwipe navRef={navRef}>
      <Tabs tabBar={(props) => <TabBar {...props} navRef={navRef} />}
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.paper }, animation: 'shift' }}>
        {/* Back from a deck that went into its card, Ce soir fades in around it; to and from its picks, they slide. */}
        {TABS.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} options={() => switchOptions({})} />)}
        {/* Not href: null. Expo Router redirects away from a focused hidden tab,
            which bounced every deck straight back to Ce soir. TabBar only draws TABS. */}
        <Tabs.Screen name="deck/[id]" options={() => switchOptions({ animation: 'none' })} />
      </Tabs>
    </TabSwipe>
  );
}
