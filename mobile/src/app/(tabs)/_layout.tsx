// The four tabs, in a floating bar: Ce soir, Recipes, Groceries, Us (Me for a household of one).
// On iOS 26+ the bar is Liquid Glass, so it follows the user's glass settings
// (Clear / Tinted, Reduce Transparency); elsewhere it's the cards' glass.
// Only the four tabs show it: a deck (deck/[id] lives here) opens in front of it.
// A sideways swipe anywhere on a tab moves to the next or previous one.

import { useEffect, useRef, type RefObject } from 'react';
import { usePathname } from 'expo-router';
import { Tabs, type BottomTabBarProps, type BottomTabNavigationOptions } from 'expo-router/tabs';
import { GlassView } from 'expo-glass-effect';
import { Dimensions, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import Reanimated, { Easing as REasing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSolo } from '@shared/lib/eaters.ts';
import { GLASS, TAB_BAR } from '@/components/Frosted.tsx';
import { Icon, type IconName } from '@/components/Icon.tsx';
import { useSlidingThumb } from '@/components/ui.tsx';
import { tabSwitch, useBarCovered } from '@/features/tonight/DeckZoom.tsx';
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

/** The push between Ce soir and a deck, which the bar follows (SLIDE). */
const SLIDE_MS = 280;
/** Otherwise the bar sinks off the bottom, and rises back. */
const SINK_MS = 200;

/**
 * The bar belongs to the tabs' own pages: as a deck slides in, it leaves with
 * Ce soir; as one opens from its card (or is dealt), it sinks out of the way.
 * Moved, never faded: Liquid Glass doesn't draw well under a changing opacity.
 */
function useBarAway(hidden: boolean, sink: number) {
  const away = useSharedValue(hidden ? 1 : 0);
  const sideways = useSharedValue(false);
  const was = useRef(hidden);
  useEffect(() => {
    if (was.current === hidden) return;
    was.current = hidden;
    const slides = tabSwitch() === 'slide';
    sideways.set(slides);
    const move = withTiming(hidden ? 1 : 0, { duration: slides ? SLIDE_MS : SINK_MS, easing: REasing.out(REasing.cubic) });
    // From the deal's loader to its deck, nothing covers the bar for a moment: it doesn't start back up.
    away.set(hidden || slides ? move : withDelay(60, move));
  }, [hidden, away, sideways]);
  const { width } = Dimensions.get('window');
  // Once sunk it waits off the left edge: below the screen, a browser could scroll down to it.
  return useAnimatedStyle(() => ({
    transform: sideways.get() || away.get() === 1
      ? [{ translateX: -width * away.get() }, { translateY: 0 }]
      : [{ translateX: 0 }, { translateY: sink * away.get() }],
  }));
}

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
  const covered = useBarCovered();
  const hidden = !!current?.startsWith('deck') || (current === 'index' && covered);
  // Its height, its gap and its shadow.
  const away = useBarAway(hidden, insets.bottom + TAB_BAR.bottom + TAB_BAR.height + 40);
  return (
    <Reanimated.View onLayout={thumb.onLayout} pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden}
      accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[{ position: 'absolute', left: space(7), right: space(7), bottom: insets.bottom + TAB_BAR.bottom, flexDirection: 'row', padding: 6, borderRadius: 999, boxShadow: shadow.bar, ...(GLASS ? null : { backgroundColor: c.glass, borderWidth: 0.5, borderColor: c.line }) }, away]}>
      {/* The app's own theme, not the phone's, picks light or dark glass. */}
      {GLASS && <GlassView pointerEvents="none" colorScheme={scheme} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />}
      {/* The soft pill slides to the open tab. */}
      <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', top: 6, left: 6, height: 50, borderRadius: 999, backgroundColor: c['accent-soft'] }, thumb.style]} />
      {TABS.map((tab) => {
        const on = tab.name === active;
        const color = on ? c['accent-text'] : c['ink-2'];
        return (
          <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }} focusable={!hidden}
            onPress={() => {
              const route = state.routes.find((r) => r.name === tab.name);
              if (route) navigateToTab(route.key);
            }}
            style={({ pressed }) => ({ flex: 1, height: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: pressed && !on ? c.sunken : undefined, opacity: pressed && on ? 0.7 : 1 })}>
            <Icon name={solo && tab.name === 'us' ? 'person' : tab.icon} color={color} />
            <Text style={[type.tab, { color }]}>{t(solo && tab.name === 'us' ? 'tabs.me' : tab.label)}</Text>
          </Pressable>
        );
      })}
    </Reanimated.View>
  );
}

/** How far (pt) a finger goes sideways before it's a tab swipe: past a grocery row's own swipe (10). */
const SWIPE_START = 30;
/** Let go past this (pt), or flicked faster than FLICK (pt/s), the tab changes. */
const SWIPE_TURN = 80;
const FLICK = 600;

/**
 * Sideways swipes between the tabs. Not on a deck, whose cards swipe, nor while one is dealt or opens. Things
 * that scroll or swipe sideways inside a tab (chip rows, the week strip, a
 * grocery row's swipe to remove) start sooner, so they keep their swipe.
 */
function TabSwipe({ navRef, children }: { navRef: RefObject<TabNav | null>; children: React.ReactNode }) {
  const onDeck = usePathname().startsWith('/deck');
  const covered = useBarCovered();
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
    enabled: !onDeck && !covered,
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
  transitionSpec: { animation: 'timing', config: { duration: SLIDE_MS, easing: Easing.out(Easing.cubic) } },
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
