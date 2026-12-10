// "Building your profile" (the web app's screens/onboarding/ProfileLoader.tsx):
// between the taste quiz's last card and "All set!". Three lines tick one
// after another (Your tastes, Your kitchen, Your recipes) while the answers
// are saved; no deck is dealt here. It moves on at 1.5 s or when the save is
// done, whichever is later; with reduced motion, the three tick at once and
// it takes 0.6 s. No button, unless the save fails: then the standard error
// and "Try again".
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Button, Icon, T } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';
import { ErrorText, StepFooter } from './Step.tsx';

/** When each line ticks, and when the screen moves on (ms). */
const TICKS = [400, 800, 1200];
const TOTAL = 1500;
const REDUCED_TOTAL = 600;

const LINES = ['tastes', 'kitchen', 'recipes'] as const;
const TICK = 28;

/** A sage circle with a check, growing in from 0.6 over 200ms (at once with reduced motion). */
function Tick({ reduced }: { reduced: boolean }) {
  const { c } = useTheme();
  const scale = useSharedValue(reduced ? 1 : 0.6);
  useEffect(() => {
    if (!reduced) scale.set(withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }));
  }, [reduced, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={[{ width: TICK, height: TICK, borderRadius: TICK / 2, backgroundColor: c.sage, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Icon name="check" size={16} strokeWidth={3} color={c['on-accent']} />
    </Animated.View>
  );
}

/** The line being worked on: an accent arc going round a soft ring. */
function Working() {
  const { c } = useTheme();
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withRepeat(withTiming(1, { duration: 800, easing: Easing.linear }), -1));
  }, [turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  return (
    <Animated.View style={[{ width: TICK, height: TICK, borderRadius: TICK / 2, borderWidth: 2.5, borderColor: c['accent-soft'], borderTopColor: c.accent }, style]} />
  );
}

export function ProfileLoader({ save, onDone }: { save: () => Promise<void>; onDone: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [timed, setTimed] = useState(0);
  const [saved, setSaved] = useState<'pending' | 'done' | 'failed'>('pending');
  const [attempt, setAttempt] = useState(0);
  const started = useRef(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // The first two lines tick on time; the last waits for the save too.
  useEffect(() => {
    started.current = Date.now();
    if (reduced) return;
    const timers = TICKS.map((ms, i) => setTimeout(() => setTimed(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [reduced]);

  useEffect(() => {
    let live = true;
    save().then(() => live && setSaved('done'), () => live && setSaved('failed'));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (saved !== 'done') return;
    const left = (reduced ? REDUCED_TOTAL : TOTAL) - (Date.now() - started.current);
    const id = setTimeout(() => done.current(), Math.max(0, left));
    return () => clearTimeout(id);
  }, [saved, reduced]);

  const ticked = reduced ? (saved === 'done' ? 3 : 0) : Math.min(timed, saved === 'done' ? 3 : 2);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top }}>
      <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(7) }}>
        <View accessible={false} style={{ width: 148, height: 148, borderRadius: 74, backgroundColor: c['accent-wash'], alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bowlSteam" size={44} color={c.accent} />
          </View>
        </View>
        <T v="title-m" center accessibilityRole="header" style={{ marginTop: space(9), marginBottom: space(8) }}>{t('quiz.loader.title')}</T>
        <View style={{ gap: space(6) }}>
          {LINES.map((line, i) => {
            const on = i < ticked;
            return (
              <View key={line} style={{ flexDirection: 'row', alignItems: 'center', gap: space(5) }}>
                {on ? <Tick reduced={reduced} />
                  : i === ticked && saved !== 'failed' ? <Working />
                    : <View style={{ width: TICK, height: TICK, borderRadius: TICK / 2, borderWidth: 2.5, borderColor: c['accent-soft'] }} />}
                <T v="headline" color={on ? 'ink' : 'muted'}>{t(`quiz.loader.${line}`)}</T>
              </View>
            );
          })}
        </View>
      </View>
      {saved === 'failed' && (
        <StepFooter>
          <ErrorText>{t('app.error')}</ErrorText>
          <Button block onPress={() => { setSaved('pending'); setAttempt((a) => a + 1); }}>{t('app.retry')}</Button>
        </StepFooter>
      )}
    </View>
  );
}
