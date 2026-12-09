// Three illustrated recipe cards fanned out (the web app's .ob-fan): left,
// right, and the one in front. Account, taste quiz intro and Done.
// `open`: the cards start stacked, the front one rises in and the other two
// fan out from behind it. `float`: then the front card drifts gently up and
// down. Neither moves with Reduce Motion on.
import { useEffect } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing, Extrapolation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import type { Fan as FanArt } from '@web/lib/onboardingArt.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';

const W = 150;
const H = 190;
const SPRING = { damping: 16, stiffness: 110, mass: 0.9 };
/** When the side cards start fanning out, after the front one (ms). */
const SIDES_AFTER = 160;
/** How long the cards take to open, roughly: text can follow them. */
export const FAN_OPEN_MS = 520;

/** Where each card ends up. */
const PLACES = [
  { x: -46, y: 0, r: -12, z: 1 },
  { x: 46, y: -8, r: 9, z: 2 },
  { x: 0, y: 6, r: -2, z: 3 },
];

function Card({ src, place, progress, bob }: {
  src: string; place: (typeof PLACES)[number]; progress: SharedValue<number>; bob: SharedValue<number>;
}) {
  const { shadow } = useTheme();
  const front = place.z === 3;
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: front ? interpolate(p, [0, 0.35], [0, 1], Extrapolation.CLAMP) : interpolate(p, [0, 0.15], [0, 1], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(p, [0, 1], [0, place.x]) },
        { translateY: interpolate(p, [0, 1], [front ? 24 : 10, place.y]) + (front ? bob.get() : 0) },
        { rotate: `${interpolate(p, [0, 1], [0, place.r])}deg` },
        { scale: interpolate(p, [0, 1], [front ? 0.9 : 0.94, 1]) },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', width: W, height: H, borderRadius: radius.xl, boxShadow: shadow.raised, zIndex: place.z }, style]}>
      <Image source={src} contentFit="cover" style={{ width: W, height: H, borderRadius: radius.xl }} />
    </Animated.View>
  );
}

export function Fan({ art, open, float }: { art: FanArt; open?: boolean; float?: boolean }) {
  const still = useReducedMotion();
  const animate = open && !still;
  const front = useSharedValue(animate ? 0 : 1);
  const sides = useSharedValue(animate ? 0 : 1);
  const bob = useSharedValue(0);
  useEffect(() => {
    if (!animate) return;
    front.set(withSpring(1, SPRING));
    sides.set(withDelay(SIDES_AFTER, withSpring(1, SPRING)));
    if (float) {
      const ease = Easing.inOut(Easing.sin);
      bob.set(withDelay(FAN_OPEN_MS + 300, withRepeat(withSequence(
        withTiming(-5, { duration: 1600, easing: ease }),
        withTiming(0, { duration: 1600, easing: ease }),
      ), -1)));
    }
  }, [animate, float, front, sides, bob]);
  const [left, right, middle] = art;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={{ height: 250, marginTop: space(6), marginBottom: space(4), alignItems: 'center', justifyContent: 'center' }}>
      <Card src={left} place={PLACES[0]} progress={sides} bob={bob} />
      <Card src={right} place={PLACES[1]} progress={sides} bob={bob} />
      <Card src={middle} place={PLACES[2]} progress={front} bob={bob} />
    </View>
  );
}
