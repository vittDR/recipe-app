// "Deal the deck" (web/src/screens/deck/DealLoader.tsx; the timing, the
// riffle's keyframes and the pacing are shared, @web/lib/dealLoader.ts): Ce
// soir while deal-deck works. Six card backs rise into place and riffle every
// 1.4 s, with a line of copy and three dots under them. Laid out like the
// Swipe screen (the same header, a hidden progress bar and button row), so the
// deck sits where the Swipe card grows from in the reveal (Swipe.tsx).
import { useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, Platform, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing, FadeIn, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useI18n } from '@platform/i18n';
import { copyStep, DEAL, DECK_CARD, DECK_DROP, COPY_GAP, EASE, RIFFLE } from '@web/lib/dealLoader.ts';
import { AvatarPair, Icon, Screen, T, TabHeader, photoUrl } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

const BACK = '#C24E33';

/** A cubic-bezier easing that runs on the UI thread (CSS's cubic-bezier(x1, y1, x2, y2)). */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  return (t: number) => {
    'worklet';
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Solve x(u) = t for u (Newton, then bisection if it strays), then return y(u).
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    let u = t;
    for (let i = 0; i < 8; i++) {
      const x = ((ax * u + bx) * u + cx) * u - t;
      const dx = (3 * ax * u + 2 * bx) * u + cx;
      if (Math.abs(x) < 1e-5 || Math.abs(dx) < 1e-6) break;
      u -= x / dx;
    }
    if (u < 0 || u > 1) {
      let lo = 0;
      let hi = 1;
      u = t;
      for (let i = 0; i < 20; i++) {
        const x = ((ax * u + bx) * u + cx) * u;
        if (x < t) lo = u;
        else hi = u;
        u = (lo + hi) / 2;
      }
    }
    return ((ay * u + by) * u + cy) * u;
  };
}

const riffleEase = bezier(...EASE.riffle);
export const growEase = Easing.bezier(...EASE.grow);

/** The deck's place in the card area: centred, a little below the middle. */
export const DECK_PLACE: ViewStyle = {
  position: 'absolute', left: '50%', top: '50%',
  marginLeft: -DECK_CARD.width / 2, marginTop: DECK_DROP - DECK_CARD.height / 2,
  width: DECK_CARD.width, height: DECK_CARD.height,
};

// Faint 135° stripes, white at 6 %, every 12 pt (6 on, 6 off) across about 250 pt.
const STRIPES = (() => {
  const stops: string[] = [];
  const len = 252;
  for (let at = 0; at < len; at += 12) {
    const a = (at / len) * 100;
    const b = ((at + 6) / len) * 100;
    const e = ((at + 12) / len) * 100;
    stops.push(`rgba(255,255,255,0.06) ${a.toFixed(2)}%`, `rgba(255,255,255,0.06) ${b.toFixed(2)}%`,
      `rgba(255,255,255,0) ${b.toFixed(2)}%`, `rgba(255,255,255,0) ${Math.min(100, e).toFixed(2)}%`);
  }
  return `linear-gradient(135deg, ${stops.join(', ')})`;
})();

/** A card back: terracotta, an inner rule over faint stripes, the Tonight bowl on a white disc. Fills its parent. */
export function CardBack({ shadow = true }: { shadow?: boolean }) {
  return (
    <View style={{
      flex: 1, borderRadius: DECK_CARD.radius, backgroundColor: BACK, alignItems: 'center', justifyContent: 'center',
      boxShadow: shadow ? '0 1px 1px rgba(90,25,10,0.25), 0 10px 24px rgba(90,25,10,0.16)' : undefined,
    }}>
      <View style={{
        position: 'absolute', top: 8, left: 8, right: 8, bottom: 8, borderRadius: 12,
        borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.32)', backgroundImage: STRIPES,
      }} />
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bowlSteam" size={24} color={BACK} />
      </View>
    </View>
  );
}

/** One card of the riffling deck: its keyframes, each stretch eased like CSS's animation-timing-function. */
function RiffleCard({ index, clock }: { index: number; clock: SharedValue<number> }) {
  const frames = RIFFLE[index];
  const style = useAnimatedStyle(() => {
    const p = clock.get();
    let k = 0;
    while (k < frames.length - 2 && p > frames[k + 1].at) k++;
    const a = frames[k];
    const b = frames[k + 1];
    const e = riffleEase(Math.min(1, Math.max(0, (p - a.at) / (b.at - a.at))));
    return {
      zIndex: Math.round(a.z + (b.z - a.z) * e),
      transform: [
        { translateX: a.x + (b.x - a.x) * e },
        { translateY: a.y + (b.y - a.y) * e },
        { rotate: `${a.r + (b.r - a.r) * e}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, style]}>
      <CardBack />
    </Animated.View>
  );
}

/** Three dots, each pulsing to terracotta and up 3 pt on a 2.4 s cycle, 0.3 s apart. */
function Dot({ index, clock }: { index: number; clock: SharedValue<number> }) {
  const { c } = useTheme();
  const soft = c['accent-dash'];
  const strong = c.accent;
  const style = useAnimatedStyle(() => {
    const phase = (((clock.get() - index * 0.125) % 1) + 1) % 1;
    const s = phase < 0.3 ? phase / 0.3 : phase < 0.6 ? 1 - (phase - 0.3) / 0.3 : 0;
    const v = s * s * (3 - 2 * s);
    return { backgroundColor: interpolateColor(v, [0, 1], [soft, strong]), transform: [{ translateY: -3 * v }] };
  });
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3 }, style]} />;
}

export function DealLoader({ title, people, lines, onBegin }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen: the riffles count from now. */
  onBegin: () => void;
}) {
  const { t } = useI18n();
  const still = useReducedMotion();
  const [step, setStep] = useState(-1);
  const enter = useSharedValue(still ? 1 : 0);
  const riffle = useSharedValue(0);
  const dots = useSharedValue(0);

  useLayoutEffect(() => {
    onBegin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const start = Date.now();
    const timers = DEAL.copyAt.map((at) => setTimeout(() => setStep(copyStep(Date.now() - start)), at));
    return () => timers.forEach(clearTimeout);
  }, []);
  useEffect(() => {
    if (still) return;
    enter.set(withTiming(1, { duration: DEAL.enter, easing: growEase }));
    riffle.set(withDelay(DEAL.firstRiffle, withRepeat(withTiming(1, { duration: DEAL.riffle, easing: Easing.linear }), -1, false)));
    dots.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1, false));
  }, [still, enter, riffle, dots]);
  // iOS has no polite live region: each line is announced.
  useEffect(() => {
    if (step >= 0 && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(lines[step]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const deckIn = useAnimatedStyle(() => {
    const e = enter.get();
    return { opacity: e, transform: [{ translateY: 60 * (1 - e) }, { scale: 0.82 + 0.18 * e }] };
  });
  const below = DECK_DROP + DECK_CARD.height / 2;

  return (
    <Screen tabs scroll={false} contentStyle={{ gap: space(5) }}>
      <View style={{ marginBottom: -space(5) }}>
        <TabHeader overline={t('tonight.dealing')} title={title} right={<AvatarPair people={people} />} />
      </View>
      <View style={{ height: 4 }} />
      <View style={{ flex: 1, minHeight: 300 }}>
        <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[DECK_PLACE, deckIn]}>
          {RIFFLE.map((_, i) => <RiffleCard key={i} index={i} clock={riffle} />)}
        </Animated.View>
        <View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: below + COPY_GAP, height: 20 }}>
          {step >= 0 && (
            <Animated.View key={step} entering={still ? undefined : FadeIn.duration(250)}>
              <T v="callout" color="muted" weight="600" center style={{ fontSize: 15 }}>{lines[step]}</T>
            </Animated.View>
          )}
        </View>
        {!still && (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: below + COPY_GAP + 32, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
            {[0, 1, 2].map((i) => <Dot key={i} index={i} clock={dots} />)}
          </View>
        )}
      </View>
      {/* The Swipe screen's button row, kept clear. */}
      <View style={{ height: 62 }} />
    </Screen>
  );
}

/** A photo fetched ahead, so the reveal's flip never shows an empty card. */
export async function preloadPhoto(path: string | null): Promise<void> {
  const url = photoUrl(path);
  if (url) await Image.prefetch(url, 'memory-disk');
}
