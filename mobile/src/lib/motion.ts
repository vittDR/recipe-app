// Reduce Motion: right from the first frame (Reanimated reads it at start-up)
// and followed while the app is open (a change in Settings shows at once).
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

export function useStill(): boolean {
  const atStart = useReducedMotion();
  const [still, setStill] = useState(atStart);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setStill(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return still;
}
