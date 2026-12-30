// How a swipe card moves (the deck's cards, features/tonight/Swipe.tsx, and
// the taste quiz's, features/onboarding/TasteQuiz.tsx): it follows the finger
// (a pan; a tap opens it), is thrown off the way it went (a must-have lifts,
// straightens, glows and flies up), goes straight back to its place when let
// go short of a verdict, and flies back in from where it went on undo. The thresholds are
// shared (@shared/lib/swipeQueue.ts).
import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SWIPE_UP, SWIPE_X } from '@shared/lib/swipeQueue.ts';
import type { Verdict } from '@shared/lib/types.ts';

/** Back to its place, from a short drag or an undo: slows into it and stops there, never past it. */
const HOME = { duration: 280, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };

/** Where a card went for a verdict, for undo to bring it back from. */
export function offFor(verdict: Verdict, width: number, height: number) {
  if (verdict === 'must') return { x: 0, y: -height * 1.15 };
  const sign = verdict === 'yes' ? 1 : -1;
  return { x: sign * (width * 1.15 + 120), y: -40 };
}

export function useSwipeCard({ enabled, leaving, returnFrom, onVerdict, onOpen }: {
  /** Follows the finger and opens on a tap (the top card, not leaving). */
  enabled: boolean;
  /** The verdict it is leaving with. */
  leaving: Verdict | null | undefined;
  /** Undo brought it back: it flies in from where this verdict sent it. */
  returnFrom: Verdict | null | undefined;
  onVerdict: (v: Verdict) => void;
  onOpen: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const from = returnFrom ? offFor(returnFrom, width, height) : null;
  const x = useSharedValue(from?.x ?? 0);
  const y = useSharedValue(from?.y ?? 0);
  // 1 while it can tilt with the drag; a must-have straightens as it lifts.
  const tilt = useSharedValue(1);
  const lift = useSharedValue(1);
  // Held: a little smaller, like any button (Press), until the finger lifts or drags.
  const held = useSharedValue(1);

  // Undo: flies back in from where it went, straight into place.
  useEffect(() => {
    if (!returnFrom) return;
    x.set(withTiming(0, HOME));
    y.set(withTiming(0, HOME));
  }, [returnFrom, x, y]);

  // Leaving: thrown off the way it was dragged, or straight out when a button sent it.
  useEffect(() => {
    if (!leaving) return;
    const fx = x.get();
    const fy = y.get();
    if (leaving === 'must') {
      tilt.set(withTiming(0, { duration: 140 }));
      x.set(withTiming(fx * 0.3, { duration: 140 }));
      y.set(withSequence(
        withTiming(fy * 0.3 - 10, { duration: 140, easing: Easing.bezier(0.2, 0.9, 0.3, 1) }),
        withTiming(fy * 0.3 - 16, { duration: 410 }),
        withTiming(-height * 1.15, { duration: 230, easing: Easing.bezier(0.55, 0, 0.85, 0.35) }),
      ));
      lift.set(withSequence(withTiming(1.035, { duration: 140 }), withTiming(1.04, { duration: 410 }), withTiming(0.98, { duration: 230 })));
      return;
    }
    const sign = leaving === 'yes' ? 1 : -1;
    const tx = sign * (width * 1.15 + 120);
    // Keep the angle of the throw, a little upward when there was none.
    const ty = Math.abs(fx) > 1 ? Math.max(-height / 2, Math.min(height / 2, (fy * tx) / fx)) : -40;
    const throwing = { duration: 320, easing: Easing.bezier(0.2, 0.7, 0.3, 1) };
    x.set(withTiming(tx, throwing));
    y.set(withTiming(ty, throwing));
  }, [leaving, x, y, tilt, lift, width, height]);

  const pan = Gesture.Pan()
    .enabled(enabled)
    .onUpdate((e) => {
      x.set(e.translationX);
      y.set(e.translationY);
    })
    .onEnd((e) => {
      const dx = e.translationX;
      const dy = e.translationY;
      if (dy < -SWIPE_UP && Math.abs(dx) < 60) scheduleOnRN(onVerdict, 'must');
      else if (dx > SWIPE_X) scheduleOnRN(onVerdict, 'yes');
      else if (dx < -SWIPE_X) scheduleOnRN(onVerdict, 'pass');
      else {
        // Let go short of a verdict: straight back into place.
        x.set(withTiming(0, HOME));
        y.set(withTiming(0, HOME));
      }
    });
  const tap = Gesture.Tap().enabled(enabled)
    .onBegin(() => held.set(withTiming(0.97, { duration: 100 })))
    .onFinalize(() => held.set(withTiming(1, { duration: 160 })))
    .onEnd(() => scheduleOnRN(onOpen));
  const gesture = Gesture.Exclusive(pan, tap);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { rotate: `${(x.get() / 20) * tilt.get()}deg` },
      { scale: lift.get() * held.get() },
    ],
  }));

  return { x, y, gesture, style };
}
