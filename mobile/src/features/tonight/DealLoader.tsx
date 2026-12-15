// "Deal the deck" (the loaders'
// motion, the timing and the pacing are shared, @shared/lib/dealLoader.ts): over
// Ce soir while deal-deck works. Its paper fades in over the screen while the
// deal card's fanned cards gather into the deck (or it rises into place,
// without the fan), which then plays one of the loaders (cut & mix, the trick,
// the card trick, thrown too hard), each card posed on the UI thread every frame
// from the shared motion, with a line of copy and three dots under it. Laid
// out like the Swipe screen (the same header, a hidden progress bar and
// button row), so the deck sits where the Swipe card grows from in the
// reveal (Swipe.tsx).
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing, FadeIn, FadeOut, interpolateColor, useAnimatedStyle, useDerivedValue, useSharedValue, withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import {
  cardPose, copyStep, copyTimes, cubic, DEAL, DECK_CARD, DECK_COLORS, DECK_DROP, COPY_GAP, DISH, EASE, GATHER, gatherStart, LOADERS, markAt, MARKS,
  pickLoader, type DealtCard, type FanPose, type LoaderKind,
} from '@shared/lib/dealLoader.ts';
import { TRICK_DISH } from '@shared/lib/deckArt.ts';
import { AvatarPair, Icon, T, TabHeader, photoUrl } from '@/components/ui.tsx';
import { useStill } from '@/lib/motion.ts';
import { space, useTheme } from '@/theme/index.tsx';

/** A cubic-bezier easing that runs on the UI thread (CSS's cubic-bezier(x1, y1, x2, y2)). */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const e = [x1, y1, x2, y2];
  return (t: number) => {
    'worklet';
    return cubic(e, t);
  };
}

export const growEase = Easing.bezier(...EASE.grow);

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
export function CardBack({ color = DECK_COLORS[0], shadow = true, radius = DECK_CARD.radius }: { color?: string; shadow?: boolean; radius?: number }) {
  const d = DECK_CARD.disc;
  return (
    <View style={{
      flex: 1, borderRadius: radius, backgroundColor: color, alignItems: 'center', justifyContent: 'center',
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

/** The deck's point: the centre of the card area, a little below the middle. Cards are centred on it. */
const DECK_POINT = { position: 'absolute' as const, left: '50%' as const, top: '50%' as const, marginTop: DECK_DROP, width: 0, height: 0 };

/**
 * One card of the loader: posed from the shared motion at the clock's time
 * (held still from `stop`, once the reveal's moment is decided). While
 * `gather` runs (0 to 1, eased) it comes from its start on the fan, face down,
 * fading in. The trick's dish card has the poke bowl on its face.
 */
function DeckCard({ kind, index, clock, stop, gather, starts }: {
  kind: LoaderKind; index: number; clock: SharedValue<number>; stop: SharedValue<number>;
  gather: SharedValue<number>; starts: SharedValue<Start[] | null>;
}) {
  const spec = LOADERS[kind];
  const trickDish = kind === 'trick' && index === DISH;
  // The card's pose this frame, worked out once for the styles below.
  const pose = useDerivedValue(() => {
    const held = stop.get();
    return cardPose(kind, index, clock.get(), held < 0 ? null : held);
  });
  const style = useAnimatedStyle(() => {
    const st = starts.get()?.[index];
    const g = gather.get();
    // Gathering, before the deck has been measured: not shown yet.
    if (g < 1 && !st) return { opacity: 0 };
    const p = pose.get();
    if (st && g < 1) {
      return {
        zIndex: p.z,
        opacity: Math.min(1, g / 0.4),
        transform: [
          { translateX: st.x + (p.x - st.x) * g },
          { translateY: st.y + (p.y - st.y) * g },
          { rotate: `${st.r + (p.r - st.r) * g}deg` },
          { scaleX: st.s + (p.s - st.s) * g },
          { scaleY: st.s + (p.sy - st.s) * g },
        ],
      };
    }
    return {
      zIndex: p.z,
      opacity: 1,
      transform: [
        { translateX: p.x }, { translateY: p.y }, { rotate: `${p.r}deg` }, { scaleX: p.s }, { scaleY: p.sy },
      ],
    };
  });
  // The turn over, on a view of its own inside the card: iOS gives zIndex a depth (zPosition), so a
  // card turning in 3D beside its zIndex would cut through the cards under it. A child is drawn
  // flat into its parent, so turning there keeps the card wholly over the ones it sits on.
  const turn = useAnimatedStyle(() => {
    const st = starts.get()?.[index];
    if (st && gather.get() < 1) return { transform: [{ perspective: 900 }, { rotateY: '0deg' }] };
    const ry = pose.get().ry;
    return { transform: [{ perspective: 900 }, { rotateY: `${ry}deg` }] };
  });
  // Turned past halfway, the face shows (backface hiding isn't dependable on Android).
  // Only the trick's dish card has a face: the others skip the work.
  const shows = (face: boolean) => () => {
    'worklet';
    if (!trickDish) return {};
    const ry = pose.get().ry;
    return { opacity: (Math.cos((ry * Math.PI) / 180) < 0) === face ? 1 : 0 };
  };
  const back = useAnimatedStyle(shows(false));
  const face = useAnimatedStyle(shows(true));
  return (
    <Animated.View style={[{
      position: 'absolute', left: -spec.width / 2, top: -spec.height / 2, width: spec.width, height: spec.height,
      transformOrigin: spec.origin === 'bottom' ? '50% 100%' : '50% 50%',
    }, style]}>
      <Animated.View style={[{ flex: 1 }, turn]}>
        <Animated.View style={[{ flex: 1 }, trickDish ? back : null]}>
          <CardBack color={spec.colors[index]} radius={spec.radius} />
        </Animated.View>
        {trickDish && (
          <Animated.View style={[{
            ...StyleSheet.absoluteFill, transform: [{ rotateY: '180deg' }],
            borderRadius: spec.radius, borderWidth: 4, borderColor: '#fff', backgroundColor: '#fff', overflow: 'hidden',
            boxShadow: '0 1px 1px rgba(90,25,10,0.2), 0 10px 24px rgba(90,25,10,0.16)',
          }, face]}>
            <Image source={TRICK_DISH} style={{ flex: 1 }} contentFit="cover" />
          </Animated.View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * One of the marks over the deck (MARKS): the trick's sparkles round the dish
 * card before the reveal, thrown too hard's "Oops.", the card trick's puff and sparkles.
 */
function Mark({ kind, index, clock, stop }: { kind: LoaderKind; index: number; clock: SharedValue<number>; stop: SharedValue<number> }) {
  const { t } = useI18n();
  const mark = MARKS[kind][index];
  const style = useAnimatedStyle(() => {
    const held = stop.get();
    const m = markAt(kind, index, clock.get(), held < 0 ? null : held);
    return { opacity: m.o, transform: [{ translateX: m.x }, { translateY: m.y }, { rotate: `${m.r}deg` }, { scale: m.s }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, zIndex: 40, transformOrigin: mark.foot ? '0% 100%' : '50% 50%' }, style]}>
      <Text numberOfLines={1} style={{
        color: mark.color, fontSize: mark.size, lineHeight: mark.size, fontWeight: mark.bold ? '700' : undefined,
      }}>{mark.text === 'oops' ? t('deal.oops') : mark.text}</Text>
    </Animated.View>
  );
}

/**
 * The loader's other cards as the reveal starts (Swipe.tsx), fading out round
 * the hero; `centre` is the deck's point in the card area.
 */
export function DealRest({ cards, centre }: { cards: DealtCard[]; centre: { x: number; y: number } }) {
  const fade = useSharedValue(1);
  useEffect(() => {
    fade.set(withTiming(0, { duration: DEAL.restFade, easing: Easing.in(Easing.quad) }));
  }, [fade]);
  const style = useAnimatedStyle(() => ({ opacity: fade.get() }));
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', left: centre.x, top: centre.y, width: 0, height: 0, zIndex: 4 }, style]}>
      {cards.map((card, i) => (
        <View key={i} style={{
          position: 'absolute', left: card.x - card.width / 2, top: card.y - card.height / 2, width: card.width, height: card.height,
          zIndex: card.z, transform: [{ rotate: `${card.r}deg` }],
        }}>
          <CardBack color={card.color} radius={card.radius} />
        </View>
      ))}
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

export function DealLoader({ title, people, lines, onBegin, from, stopAt, firstDeck = false }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen, playing `kind`: the loader's clock counts from now. */
  onBegin: (kind: LoaderKind) => void;
  /** The deal card's fan at the tap, for the backs to gather from; null: the deck rises in. */
  from: FanPose[] | null;
  /** The reveal's moment once decided (ms after onBegin): the deck holds still there. */
  stopAt: number | null;
  /** Their first deck: never thrown too hard. */
  firstDeck?: boolean;
}) {
  const { t, list } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useStill();
  // Picked as the loader opens; with reduced motion, a still deck.
  const [kind] = useState<LoaderKind>(() => (still ? 'cut' : pickLoader(firstDeck)));
  const spec = LOADERS[kind];
  // The card trick has its own overline and lines, scripted to its motion; once it goes on into
  // Cut & mix, "Still shuffling…".
  const shown = kind === 'cardTrick' ? [...list('deal.cardTrick'), t('deal.still')] : lines;
  const times = copyTimes(kind);
  const gathering = !!from && !still;
  const [step, setStep] = useState(-1);
  // Gathering: the deck is in place at once (each back comes from the fan); otherwise it rises.
  const enter = useSharedValue(still || gathering ? 1 : 0);
  const gather = useSharedValue(gathering ? 0 : 1);
  const starts = useSharedValue<Start[] | null>(null);
  const deck = useRef<ComponentRef<typeof View>>(null);
  const clock = useSharedValue(0);
  const stop = useSharedValue(-1);
  const dots = useSharedValue(0);

  useLayoutEffect(() => {
    onBegin(kind);
    // The loader's clock (ms since it opened), on the UI thread; still with reduced motion.
    const LONG = 10 * 60 * 1000;
    if (!still) clock.set(withTiming(LONG, { duration: LONG, easing: Easing.linear }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    stop.set(stopAt ?? -1);
  }, [stopAt, stop]);
  useEffect(() => {
    const start = Date.now();
    const timers = times.map((at) => setTimeout(() => setStep(copyStep(Date.now() - start, times)), at));
    return () => timers.forEach(clearTimeout);
  }, [times]);
  useEffect(() => {
    if (still) return;
    if (!gathering) enter.set(withTiming(1, { duration: DEAL.enter, easing: growEase }));
    dots.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1, false));
  }, [still, gathering, enter, dots]);
  // The deck's place on screen, against the fan's: where each back starts.
  const measureDeck = () => {
    if (!gathering || starts.get()) return;
    deck.current?.measureInWindow((x, y) => {
      starts.set(spec.colors.map((_, i) => gatherStart(kind, from!, { x, y }, i)));
      gather.set(withTiming(1, { duration: GATHER.duration, easing: growEase }));
    });
  };
  // iOS has no polite live region: each line is announced.
  useEffect(() => {
    if (step >= 0 && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(shown[step]);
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
    <Animated.View exiting={FadeOut.duration(GATHER.out)} style={StyleSheet.absoluteFill}>
      <Animated.View entering={fade} style={{ ...StyleSheet.absoluteFill, backgroundColor: c.paper }} />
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
        <Animated.View ref={deck} onLayout={measureDeck} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[DECK_POINT, deckIn]}>
          {spec.colors.map((_, i) => (
            <DeckCard key={i} kind={kind} index={i} clock={clock} stop={stop} gather={gather} starts={starts} />
          ))}
          {MARKS[kind].map((_, k) => <Mark key={k} kind={kind} index={k} clock={clock} stop={stop} />)}
        </Animated.View>
        <View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: below + COPY_GAP, height: 20 }}>
          {step >= 0 && (
            <Animated.View key={step} entering={still ? undefined : FadeIn.duration(250)}>
              <T v="callout" color="muted" weight="600" center style={{ fontSize: 15 }}>{shown[step]}</T>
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
