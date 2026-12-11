// "Deal the deck" (web/src/screens/deck/DealLoader.tsx; the timing, the
// shuffle's keyframes and the pacing are shared, @web/lib/dealLoader.ts): over
// Ce soir while deal-deck works. Its paper fades in over the screen while four
// coloured cards gather from the deal card's fanned cards into a deck (or rise
// into place, without the fan), then shuffle, one card passing in front every
// 0.75 s, with a line of copy and three dots under them. Laid out like the
// Swipe screen (the same header, a hidden progress bar and button row), so the
// deck sits where the Swipe card grows from in the reveal (Swipe.tsx).
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Platform, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing, FadeIn, FadeOut, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import {
  copyStep, CYCLE, DEAL, DECK_CARD, DECK_COLORS, DECK_DROP, COPY_GAP, EASE, GATHER, gatherStart, SHUFFLE, type FanPose,
} from '@web/lib/dealLoader.ts';
import { AvatarPair, Icon, T, TabHeader, photoUrl } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';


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

const outEase = bezier(...EASE.out);
const backEase = bezier(...EASE.back);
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

/** A card back: a solid colour, an inner rule over faint stripes, the Tonight bowl on a white disc. Fills its parent. */
export function CardBack({ color = DECK_COLORS[0], shadow = true }: { color?: string; shadow?: boolean }) {
  const d = DECK_CARD.disc;
  return (
    <View style={{
      flex: 1, borderRadius: DECK_CARD.radius, backgroundColor: color, alignItems: 'center', justifyContent: 'center',
      boxShadow: shadow ? '0 1px 1px rgba(90,25,10,0.25), 0 10px 24px rgba(90,25,10,0.16)' : undefined,
    }}>
      <View style={{
        position: 'absolute', top: DECK_CARD.inset, left: DECK_CARD.inset, right: DECK_CARD.inset, bottom: DECK_CARD.inset, borderRadius: DECK_CARD.innerRadius,
        borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.32)', backgroundImage: STRIPES,
      }} />
      <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bowlSteam" size={DECK_CARD.icon} color={DECK_COLORS[0]} />
      </View>
    </View>
  );
}

type Start = { x: number; y: number; r: number; s: number };

/**
 * One card of the shuffling deck: its keyframes, each stretch eased as the
 * data says (as CSS's per-keyframe animation-timing-function; 'step' holds,
 * then jumps), the stacking stepping with it. While `gather` runs (0 to 1,
 * eased) it comes from its start on the fan, face down, fading in.
 */
function ShuffleCard({ index, clock, gather, starts }: {
  index: number; clock: SharedValue<number>; gather: SharedValue<number>; starts: SharedValue<Start[] | null>;
}) {
  const frames = SHUFFLE[index];
  const style = useAnimatedStyle(() => {
    const st = starts.get()?.[index];
    const g = gather.get();
    // Gathering, before the deck has been measured: not shown yet.
    if (g < 1 && !st) return { opacity: 0 };
    if (st && g < 1) {
      const rest = frames[0];
      return {
        zIndex: rest.z,
        opacity: Math.min(1, g / 0.4),
        transform: [
          { translateX: st.x + (rest.x - st.x) * g },
          { translateY: st.y + (rest.y - st.y) * g },
          { rotate: `${st.r + (rest.r - st.r) * g}deg` },
          { scale: st.s + (1 - st.s) * g },
        ],
      };
    }
    const p = clock.get();
    let k = 0;
    while (k < frames.length - 2 && p > frames[k + 1].at) k++;
    const a = frames[k];
    const b = frames[k + 1];
    const u = b.at > a.at ? Math.min(1, Math.max(0, (p - a.at) / (b.at - a.at))) : 1;
    const e = a.ease === 'out' ? outEase(u) : a.ease === 'back' ? backEase(u) : a.ease === 'step' ? (u >= 1 ? 1 : 0) : u;
    return {
      zIndex: Math.round(a.z + (b.z - a.z) * e),
      opacity: 1,
      transform: [
        { translateX: a.x + (b.x - a.x) * e },
        { translateY: a.y + (b.y - a.y) * e },
        { rotate: `${a.r + (b.r - a.r) * e}deg` },
        { scale: 1 },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, style]}>
      <CardBack color={DECK_COLORS[index]} />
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

export function DealLoader({ title, people, lines, onBegin, from }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen: the shuffle counts from now. */
  onBegin: () => void;
  /** The deal card's fan at the tap, for the backs to gather from; null: the deck rises in. */
  from: FanPose[] | null;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const gathering = !!from && !still;
  const [step, setStep] = useState(-1);
  // Gathering: the deck is in place at once (each back comes from the fan); otherwise it rises.
  const enter = useSharedValue(still || gathering ? 1 : 0);
  const gather = useSharedValue(gathering ? 0 : 1);
  const starts = useSharedValue<Start[] | null>(null);
  const deck = useRef<ComponentRef<typeof View>>(null);
  const shuffle = useSharedValue(0);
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
    if (!gathering) enter.set(withTiming(1, { duration: DEAL.enter, easing: growEase }));
    shuffle.set(withDelay(DEAL.shuffleStart, withRepeat(withTiming(1, { duration: CYCLE, easing: Easing.linear }), -1, false)));
    dots.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1, false));
  }, [still, gathering, enter, shuffle, dots]);
  // The deck's place on screen, against the fan's: where each back starts.
  const measureDeck = () => {
    if (!gathering || starts.get()) return;
    deck.current?.measureInWindow((x, y, width, height) => {
      const centre = { x: x + width / 2, y: y + height / 2 };
      starts.set(SHUFFLE.map((_, i) => gatherStart(from!, centre, i)));
      gather.set(withTiming(1, { duration: GATHER.duration, easing: growEase }));
    });
  };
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

  const fade = still ? undefined : FadeIn.duration(GATHER.backdrop);

  // Over Ce soir, laid out like the Swipe screen (Screen with tabs, not scrolling). The title
  // shows at once, right over Ce soir's; its overline, the avatars and the paper fade in.
  return (
    <Animated.View exiting={FadeOut.duration(GATHER.out)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <Animated.View entering={fade} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.paper }} />
      <View style={{
        flex: 1, gap: space(5), paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(7) + 110,
      }}>
      <View style={{ marginBottom: -space(5) }}>
        <TabHeader title={title}
          overline={<Animated.View entering={fade}><T v="callout" color="muted" weight="500" style={{ fontSize: 15 }}>{t('tonight.dealing')}</T></Animated.View>}
          right={<Animated.View entering={fade}><AvatarPair people={people} /></Animated.View>} />
      </View>
      <View style={{ height: 4 }} />
      <View style={{ flex: 1, minHeight: 300 }}>
        <Animated.View ref={deck} onLayout={measureDeck} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[DECK_PLACE, deckIn]}>
          {SHUFFLE.map((_, i) => <ShuffleCard key={i} index={i} clock={shuffle} gather={gather} starts={starts} />)}
        </Animated.View>
        <View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: below + COPY_GAP, height: 20 }}>
          {step >= 0 && (
            <Animated.View key={step} entering={still ? undefined : FadeIn.duration(250)}>
              <T v="callout" color="muted" weight="600" center style={{ fontSize: 15 }}>{lines[step]}</T>
            </Animated.View>
          )}
        </View>
        {!still && (
          <Animated.View entering={fade} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: below + COPY_GAP + 32, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
            {[0, 1, 2].map((i) => <Dot key={i} index={i} clock={dots} />)}
          </Animated.View>
        )}
      </View>
      {/* The Swipe screen's button row, kept clear. */}
      <View style={{ height: 62 }} />
      </View>
    </Animated.View>
  );
}

/** A photo fetched ahead, so the reveal's flip never shows an empty card. */
export async function preloadPhoto(path: string | null): Promise<void> {
  const url = photoUrl(path);
  if (url) await Image.prefetch(url, 'memory-disk');
}
