// Something coming in: a progress from 0 to 1 (after `delay`, run by `run`)
// drawn as one of a few poses. The deck's reveal (Swipe.tsx) and the match
// moment (Moments.tsx) bring their parts in with it.
import { useEffect, type ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, type AnimatableValue } from 'react-native-reanimated';

/** How a part looks at progress v (0: not in yet, 1: in place). */
const POSES = {
  /** Fades in (also the reduced-motion version of every other). */
  fade: (v: number) => {
    'worklet';
    return { opacity: v };
  },
  /** Lifts 10 pt as it fades in. */
  rise: (v: number) => {
    'worklet';
    return { opacity: v, transform: [{ translateY: 10 * (1 - v) }] };
  },
  /** Lifts 12 pt as it fades in (the match's rows). */
  lift: (v: number) => {
    'worklet';
    return { opacity: v, transform: [{ translateY: 12 * (1 - v) }] };
  },
  /** Lifts 10 pt and grows from 96 %. */
  title: (v: number) => {
    'worklet';
    return { opacity: v, transform: [{ translateY: 10 * (1 - v) }, { scale: 0.96 + 0.04 * v }] };
  },
  /** Grows from 60 % (the card behind the revealed one). */
  tuck: (v: number) => {
    'worklet';
    return { opacity: v, transform: [{ scale: 0.6 + 0.4 * v }] };
  },
  /** The deck coming up from below. */
  enter: (v: number) => {
    'worklet';
    return { opacity: Math.min(1, v * 2), transform: [{ translateY: 56 * (1 - v) }, { scale: 0.92 + 0.08 * v }] };
  },
  /** The match's dish card: rises from below and settles at its tilt. */
  card: (v: number) => {
    'worklet';
    return {
      opacity: Math.min(1, v * 2.5),
      transform: [{ translateY: (1 - v) * 56 }, { scale: 0.88 + 0.12 * v }, { rotate: `${-1.5 * v}deg` }],
    };
  },
};
export type Pose = keyof typeof POSES;

/**
 * Brings its children in with `pose`, `delay` ms after it mounts (or after
 * `play` turns true), driven by `run` (a withTiming or withSpring to 1). With
 * `play` false it's simply there; `hidden` keeps it invisible.
 */
export function AnimateIn({ pose, play = true, delay = 0, run, hidden = false, style, pointerEvents, children }: {
  pose: Pose;
  play?: boolean;
  delay?: number;
  run: () => AnimatableValue;
  hidden?: boolean;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'box-none';
  children?: ReactNode;
}) {
  const p = useSharedValue(play ? 0 : 1);
  useEffect(() => {
    if (play) p.set(withDelay(delay, run() as number));
    // Starts again when what it plays changes, not when `run` is a new function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, delay, pose, p]);
  const draw = POSES[pose];
  const animated = useAnimatedStyle(() => draw(hidden ? 0 : p.get()));
  return <Animated.View pointerEvents={pointerEvents} style={[style, animated]}>{children}</Animated.View>;
}
