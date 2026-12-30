// Swiping a deck: one card on top, the next
// peeking behind. Drag right for yes, left to pass, up for a must-have, or
// use the buttons; undo takes back the last choice (undo_swipe()). Tapping a
// card opens the full recipe, with the same buttons. Each choice saves in the
// background, one at a time and in order; a failed save brings its card back.
// The order, the save/undo queue, the card details and badges are shared
// (@shared/lib/swipeQueue.ts, @shared/lib/deckData.ts); the card's
// physics are useSwipeCard.ts (also the taste quiz's).
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { todayIn, useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { type CardDetails, type DeckData, useCardBadge, useCardDetails } from '@shared/lib/deckData.ts';
import { DEAL, DECK_DROP, EASE, dealtDeck, dealtHero, freshlyDealt } from '@shared/lib/dealLoader.ts';
import { useEveningName } from '@shared/lib/plan.ts';
import { recipeTier, usePrices } from '@shared/lib/prices.ts';
import { groupIngredients } from '@shared/lib/products.ts';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import { type Leaving, SWIPE_UP, SWIPE_X, type SwipeDeckOptions, useSwipeDeck } from '@shared/lib/swipeQueue.ts';
import type { DeckCard, Verdict } from '@shared/lib/types.ts';
import { useTimeouts } from '@shared/lib/useTimeouts.ts';
import { AvatarPair, Icon, Press, RecipePhoto, Screen, T, TabHeader, photoUrl, toast, type IconName } from '@/components/ui.tsx';
import { AnimateIn } from '@/components/AnimateIn.tsx';
import { useStill } from '@/lib/motion.ts';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { impact, success, tick } from '@/lib/haptics.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { bezier, CardBack, DealRest, growEase } from './DealLoader.tsx';
import { GlassBadge, PriceTier } from './parts.tsx';
import { cardOf, crossfadeNext, pendingOpening, setDeckLeaver, slideNext, takeOpening, ZOOM, type ZoomCard } from './DeckZoom.tsx';
import { useSwipeCard } from './useSwipeCard.ts';

/** The action row's height, kept clear under the expanded recipe (the buttons and the padding around them). */
export const ACTIONS_H = 62 + 2 * space(6);
/** How far above the buttons the recipe starts fading out under them. */
const ACTIONS_FADE = 56;

/** The badge: a partner's must-have gets the star. */
function Badge({ card, data, inline, beside }: { card: DeckCard; data: DeckData; inline?: boolean; beside?: boolean }) {
  const badge = useCardBadge(card, data);
  if (!badge) return null;
  // Inline: placed by the recipe page (bottom left of its photo). Beside the
  // price tier (top right), it stops short of it.
  const style = inline ? { position: 'relative' as const, top: 0, left: 0, alignSelf: 'flex-start' as const }
    : beside ? { maxWidth: '64%' as const } : undefined;
  return data.partnerMusts.has(card.recipe_id)
    ? <GlassBadge icon="star" star style={style}>{badge}</GlassBadge>
    : <GlassBadge icon="dot" style={style}>{badge}</GlassBadge>;
}

/** The stamps a card shows as it goes towards a verdict (also the taste quiz's cards). */
export function Stamps({ x, y }: { x: SharedValue<number>; y: SharedValue<number> }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const yes = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, x.get() / SWIPE_X)) }));
  const pass = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, -x.get() / SWIPE_X)) }));
  const mustHave = useAnimatedStyle(() => ({
    opacity: Math.abs(x.get()) < 60 ? Math.max(0, Math.min(1, -y.get() / SWIPE_UP)) : 0,
  }));
  const stamp = (color: string) => ({
    position: 'absolute' as const, paddingVertical: space(2), paddingHorizontal: space(5), borderRadius: radius.md,
    borderWidth: 3, borderColor: color, backgroundColor: c.glass,
  });
  const word = (s: string, color: string) => <T v="title-s" color={color} style={{ textTransform: 'uppercase' }}>{s}</T>;
  return (
    <>
      <Animated.View pointerEvents="none" style={[stamp(c.accent), { top: 28, left: 24, transform: [{ rotate: '-12deg' }] }, yes]}>
        {word(t('swipe.yes'), c.accent)}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[stamp(c['ink-2']), { top: 28, right: 24, transform: [{ rotate: '12deg' }] }, pass]}>
        {word(t('swipe.pass'), c['ink-2'])}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: '40%', alignItems: 'center' }, mustHave]}>
        <View style={stamp(c['star-text'])}>{word(t('swipe.must'), c['star-text'])}</View>
      </Animated.View>
    </>
  );
}

function CardFace({ card, data, details, bodyStyle }: {
  card: DeckCard; data: DeckData; details: CardDetails | null;
  /** The reveal: the title and facts rise in once the card has turned over. */
  bodyStyle?: ReturnType<typeof useAnimatedStyle>;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const r = card.recipe;
  const portion = data.portions.get(card.recipe_id);
  const plate = portion?.kcal != null ? { kcal: portion.kcal, protein_g: portion.protein_g ?? 0 } : null;
  const lines = details ? groupIngredients(details.ingredients.get(card.recipe_id) ?? []) : [];
  const home = details?.atHome.get(card.recipe_id);
  const homeCount = home ? lines.filter((g) => g.some((l) => home.has(l.id))).length : 0;
  // The price tier, from the lines already loaded for the "at home" line: the
  // recipe as written, for its own servings (the same tier wherever it shows).
  const prices = usePrices();
  const catalog = useCatalog();
  const recipeLines = details?.ingredients.get(card.recipe_id);
  const tier = prices && catalog && recipeLines?.length ? recipeTier(recipeLines, r.servings, catalog, prices) : null;
  return (
    <>
      <View style={{ flex: 1, minHeight: 120 }}>
        <RecipePhoto recipe={r} emojiSize={72} style={{ flex: 1 }} />
        <Badge card={card} data={data} beside={!!tier} />
        {tier && prices && <PriceTier tier={tier} symbol={prices.symbol} />}
      </View>
      <Animated.View style={[{ gap: space(4), padding: space(6) }, bodyStyle]}>
        <T v="title-s" numberOfLines={2}>{recipeTitle(r, locale)}</T>
        <RecipeFacts recipe={r} plate={plate} />
        {homeCount > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <Icon name="home" size={18} color={c['sage-strong']} />
            <T v="callout" color="sage-strong" weight="600" style={{ flex: 1 }}>{t('swipe.atHome', { home: homeCount, n: lines.length })}</T>
          </View>
        )}
      </Animated.View>
    </>
  );
}

type Role = 'top' | 'peek' | 'leaving';

/**
 * One card of the stack. On top it follows the finger (a pan; a tap opens
 * it); leaving, it is thrown off the way it went (a must-have lifts, glows
 * gold and flies up); peeking, it rises as the top card is dragged.
 */
function SwipeCard({ card, role, leaving, returnFrom, pull, data, details, onVerdict, onOpen }: {
  card: DeckCard;
  role: Role;
  leaving: Leaving | null;
  /** Undo brought it back: it flies in from where this verdict sent it. */
  returnFrom: Verdict | null;
  /** How far the top card is towards a verdict, 0..1 (the card behind rises with it). */
  pull: SharedValue<number>;
  data: DeckData;
  details: CardDetails | null;
  onVerdict: (v: Verdict) => void;
  onOpen: () => void;
}) {
  const { c, shadow } = useTheme();
  // Peeking: 0, on top: 1.
  const risen = useSharedValue(role === 'peek' ? 0 : 1);
  const wanted = data.partnerMusts.has(card.recipe_id);
  useEffect(() => {
    if (role === 'peek') risen.set(0);
    else risen.set(withTiming(1, { duration: 300, easing: Easing.bezier(0.2, 0.8, 0.3, 1) }));
  }, [role, risen]);

  const verdict = role === 'leaving' ? leaving?.verdict : undefined;
  const isTop = role === 'top';
  const { x, y, gesture, style } = useSwipeCard({ enabled: isTop, leaving: verdict, returnFrom, onVerdict, onOpen, pull, risen });
  const face = useAnimatedStyle(() => ({ opacity: risen.get() }));

  const glow = wanted || verdict === 'must'
    ? shadow.must
    : role === 'peek' ? undefined : shadow.raised;
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View accessibilityElementsHidden={!isTop} importantForAccessibility={isTop ? 'auto' : 'no-hide-descendants'}
        style={[{
          ...StyleSheet.absoluteFill, borderRadius: radius['2xl'],
          backgroundColor: role === 'peek' ? c.stack : c.surface, boxShadow: glow,
        }, style]}>
        <Animated.View style={[{ flex: 1, borderRadius: radius['2xl'], overflow: 'hidden' }, face]}>
          <CardFace card={card} data={data} details={details} />
          <Stamps x={x} y={y} />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** Undo, pass, like, indispensable: the same row under the card and over the expanded recipe. */
export function Actions({ onDecide, onUndo, canUndo }: { onDecide: (v: Verdict) => void; onUndo: () => void; canUndo: boolean }) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const btn = (icon: IconName, label: string, onPress: () => void, look: { size: number; bg: string; fg: string; shadow: string; icon: number; filled?: boolean; stroke?: number }, disabled?: boolean) => (
    <Press onPress={onPress} disabled={disabled} accessibilityLabel={label}
      style={{ width: look.size, height: look.size, borderRadius: look.size / 2, backgroundColor: look.bg, boxShadow: look.shadow, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Icon name={icon} size={look.icon} filled={look.filled} strokeWidth={look.stroke ?? 2} color={look.fg} />
    </Press>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(6) }}>
      {btn('undo', t('swipe.undo'), onUndo, { size: 44, bg: c.surface, fg: c['ink-2'], shadow: shadow.card, icon: 20 }, !canUndo)}
      {btn('x', t('swipe.pass'), () => onDecide('pass'), { size: 62, bg: c.surface, fg: c['ink-2'], shadow: shadow.raised, icon: 26, stroke: 2.4 })}
      {btn('heart', t('swipe.yes'), () => onDecide('yes'), { size: 62, bg: c.accent, fg: c['on-accent'], shadow: shadow.accent, icon: 28, filled: true })}
      {btn('star', t('swipe.must'), () => onDecide('must'), { size: 44, bg: c['star-soft'], fg: c.star, shadow: shadow.card, icon: 20, filled: true })}
    </View>
  );
}

/**
 * The action row pinned over an expanded recipe (the deck's and the taste
 * quiz's): the recipe fades out under it rather than stopping at a hard edge,
 * and the faded part still scrolls.
 */
/** How far through a deck or the quiz: one segment per card, the ones done in terracotta. */
export function SegmentBar({ total, done, gap = space(1) }: { total: number; done: number; gap?: number }) {
  const { c } = useTheme();
  return (
    <View accessible={false} style={{ flexDirection: 'row', gap }}>
      {Array.from({ length: total }, (_, k) => (
        <View key={k} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k < done ? c.accent : c.line }} />
      ))}
    </View>
  );
}

/**
 * A card opened over the deck: the same recipe page as from the Recipes tab
 * (for the deck's eaters when given), a round button to fold it away, and the
 * deck's buttons pinned under it.
 */
export function ExpandedRecipe({ open, onClose, onDismiss, id, preview, table, badge, actions }: {
  open: boolean;
  onClose: () => void;
  /** After the slide-down (iOS): what was waiting on the close. */
  onDismiss?: () => void;
  id: string;
  preview: Parameters<typeof RecipeView>[0]['preview'] & Parameters<typeof recipeTitle>[0];
  table?: Parameters<typeof RecipeView>[0]['table'];
  badge?: ReactNode;
  /** Pinned under it: the deck's buttons. None: the recipe is just to read. */
  actions?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.paper }} accessibilityLabel={recipeTitle(preview, locale)}>
        <RecipeView id={id} preview={preview} table={table} bottomInset={actions ? ACTIONS_H : 0} badge={badge}
          leading={(
            <Press onPress={onClose} accessibilityLabel={t('swipe.collapse')}
              style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.glass, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="caret" color={c.ink} />
            </Press>
          )} />
        {actions && <SheetActions>{actions}</SheetActions>}
      </View>
    </Modal>
  );
}

export function SheetActions({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const p = c.paper;
  return (
    <View pointerEvents="box-none" style={{
      position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: ACTIONS_FADE, paddingBottom: insets.bottom + space(6),
      backgroundImage: `linear-gradient(to top, ${p} 0%, ${p} 55%, ${p}E6 66%, ${p}99 80%, ${p}33 92%, ${p}00 100%)`,
    }}>
      {children}
    </View>
  );
}

const flipEase = bezier(...EASE.flip);
/** Opening a deck from Ce soir (not just dealt): the cards come up into place, settling softly. */
const enterEase = Easing.bezier(0.2, 0.8, 0.3, 1);
const ENTER = { cards: 460, rise: 320, riseAt: 140 };
/**
 * The recipe sheet's slide down: iOS says when it's over (onDismiss), this is
 * only its safety net; Android has no onDismiss, so its slide's length.
 */
const SHEET_CLOSE_MS = Platform.OS === 'ios' ? 800 : 360;

/**
 * Something that comes in with the deal's reveal: `rise` lifts 10 pt and
 * fades in at `delay`; `fade` (reduced motion) just fades in; `tuck` (the
 * card behind the revealed one) grows from 0.6. Static when `mode` is null.
 */
function DealIn({ mode, delay = 0, duration, hidden = false, style, pointerEvents, children }: {
  mode: 'rise' | 'fade' | 'tuck' | 'enter' | null;
  /** Kept invisible (the revealed card, under the hero). */
  hidden?: boolean;
  delay?: number;
  duration: number;
  style?: ViewStyle;
  pointerEvents?: 'box-none';
  children: ReactNode;
}) {
  // The mode a card or row came in with: it plays once.
  const [kind] = useState(mode);
  return (
    <AnimateIn pose={kind ?? 'fade'} play={!!kind} delay={delay} hidden={hidden} style={style} pointerEvents={pointerEvents}
      run={() => withTiming(1, { duration, easing: kind === 'enter' ? enterEase : Easing.out(Easing.quad) })}>
      {children}
    </AnimateIn>
  );
}

/**
 * The deal's reveal (DealLoader.tsx): the loader's top card grows from its
 * place to the Swipe card's and turns over, lifting 14 pt halfway, onto the
 * real first card, while the loader's other cards fade out.
 */
function DealHero({ card, data, details, area }: { card: DeckCard; data: DeckData; details: CardDetails | null; area: { width: number; height: number } }) {
  const { c, shadow } = useTheme();
  const grow = useSharedValue(0);
  const flip = useSharedValue(0);
  const text = useSharedValue(0);
  useEffect(() => {
    grow.set(withTiming(1, { duration: DEAL.grow, easing: growEase }));
    flip.set(withTiming(1, { duration: DEAL.flip, easing: Easing.linear }));
    text.set(withDelay(DEAL.riseAt, withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) })));
  }, [grow, flip, text]);
  // The deck's point in the card area, and the loader's top card on it.
  const centre = { x: area.width / 2, y: area.height / 2 + DECK_DROP };
  const hero = dealtHero(data.deck.id);
  const from = { left: centre.x + hero.x - hero.width / 2, top: centre.y + hero.y - hero.height / 2, width: hero.width, height: hero.height };
  const box = useAnimatedStyle(() => {
    const g = grow.get();
    return {
      left: from.left * (1 - g),
      top: from.top * (1 - g),
      width: from.width + (area.width - from.width) * g,
      height: from.height + (area.height - from.height) * g,
    };
  });
  // Each half of the turn eased on its own, as CSS eases between keyframes.
  const turn = useAnimatedStyle(() => {
    const p = flip.get();
    const first = p < 0.5;
    const e = flipEase(first ? p / 0.5 : (p - 0.5) / 0.5);
    const angle = first ? -90 * e : -90 - 90 * e;
    const lift = first ? -14 * e : -14 * (1 - e);
    return { transform: [{ perspective: 1200 }, { translateY: lift }, { rotateY: `${angle}deg` }] };
  });
  const back = useAnimatedStyle(() => ({ opacity: flip.get() < 0.5 ? 1 : 0 }));
  const face = useAnimatedStyle(() => ({ opacity: flip.get() < 0.5 ? 0 : 1 }));
  const body = useAnimatedStyle(() => ({ opacity: text.get(), transform: [{ translateY: 8 * (1 - text.get()) }] }));
  const wanted = data.partnerMusts.has(card.recipe_id);
  const fill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
  return (
    <>
    <DealRest cards={dealtDeck(data.deck.id)?.slice(0, -1) ?? []} centre={centre} />
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', zIndex: 5 }, box]}>
      <Animated.View style={[fill, turn]}>
        <Animated.View style={[fill, { backfaceVisibility: 'hidden' }, back]}><CardBack color={hero.color} shadow={false} /></Animated.View>
        <Animated.View style={[fill, {
          backfaceVisibility: 'hidden', transform: [{ rotateY: '180deg' }], borderRadius: radius['2xl'], backgroundColor: c.surface,
          boxShadow: wanted ? shadow.must : shadow.raised,
        }, face]}>
          <View style={{ flex: 1, borderRadius: radius['2xl'], overflow: 'hidden' }}>
            <CardFace card={card} data={data} details={details} bodyStyle={body} />
          </View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
    </>
  );
}

/**
 * Opening a running deck from Ce soir (DeckZoom.tsx): the deck card's
 * picture grows from its place there to the top card's, straightening, and
 * turns into the card as it does. `shrink` runs it back.
 */
function ZoomHero({ card, data, details, from, area, dir }: {
  card: DeckCard; data: DeckData; details: CardDetails | null;
  /** The picture, in the card area's points. */
  from: ZoomCard;
  area: { width: number; height: number };
  dir: 'grow' | 'shrink';
}) {
  const { c, shadow } = useTheme();
  const g = useSharedValue(dir === 'grow' ? 0 : 1);
  useEffect(() => {
    g.set(dir === 'grow'
      ? withTiming(1, { duration: ZOOM.grow, easing: growEase })
      : withTiming(0, { duration: ZOOM.shrink, easing: Easing.inOut(Easing.cubic) }));
  }, [g, dir]);
  const box = useAnimatedStyle(() => {
    const v = g.get();
    return {
      left: from.x * (1 - v),
      top: from.y * (1 - v),
      width: from.width + (area.width - from.width) * v,
      height: from.height + (area.height - from.height) * v,
      borderRadius: radius.xl + (radius['2xl'] - radius.xl) * v,
      transform: [{ rotate: `${from.rotate * (1 - v)}deg` }],
    };
  });
  // The picture gives way to the card in the middle of the move.
  // Called from the animated styles, so a worklet: without it, iOS and Android crash as the deck opens (the web doesn't).
  const turn = (v: number) => {
    'worklet';
    return Math.max(0, Math.min(1, (v - 0.25) / 0.45));
  };
  const art = useAnimatedStyle(() => ({ opacity: 1 - turn(g.get()) }));
  const face = useAnimatedStyle(() => ({ opacity: turn(g.get()) }));
  const wanted = data.partnerMusts.has(card.recipe_id);
  const fill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', zIndex: 5, overflow: 'hidden', backgroundColor: c.surface,
        boxShadow: wanted ? `0 0 0 2px ${c.star}, 0 0 28px ${c.star}, ${shadow.raised}` : shadow.raised }, box]}>
      <Animated.View style={[fill, face]}>
        <CardFace card={card} data={data} details={details} />
      </Animated.View>
      <Animated.View style={[fill, art]}>
        <Image source={from.src} style={{ width: '100%', height: '100%' }} contentFit="cover" />
      </Animated.View>
    </Animated.View>
  );
}

/** Wraps what fades out while the deck goes back into its card. */
function Away({ away, style, children }: { away: SharedValue<number>; style?: ViewStyle; children: ReactNode }) {
  const anim = useAnimatedStyle(() => ({ opacity: 1 - away.get() }));
  return <Animated.View style={[style, anim]} pointerEvents="box-none">{children}</Animated.View>;
}

export function SwipeView({ data, onDone, onPicks, onSwiped, serial, covered = false }: {
  data: DeckData;
  onDone: () => Promise<void>;
  /** Each card swiped or brought back, and the queue saving them (useSwipeDeck). */
  onSwiped?: SwipeDeckOptions['onSwiped'];
  serial?: SwipeDeckOptions['serial'];
  /** A deck for one: opens what was liked so far ("My picks · 4", in the avatar's place). */
  onPicks?: () => void;
  /** The picks are over it. */
  covered?: boolean;
}) {
  const { t } = useI18n();
  const { userId, household, partners, memberPerson } = useSession();
  const eveningName = useEveningName();
  const details = useCardDetails(data);
  const pull = useSharedValue(0);
  const { remaining, stack, top, total, done, leaving, returning, expanded, setExpanded, decide: send, undo, canUndo, likes } = useSwipeDeck(data, {
    onDone,
    onSwiped,
    serial,
    onError: () => toast(t('app.error')),
    onDecide: (verdict) => {
      if (verdict === 'must') success();
      else impact(verdict === 'yes' ? 'medium' : 'light');
    },
    onUndo: tick,
  });
  const decide = (verdict: Verdict) => {
    if (send(verdict)) pull.set(0);
  };

  // Just dealt on Ce soir: the screen opens on the deal loader's reveal (DealLoader.tsx).
  const still = useStill();
  const [dealt] = useState(() => freshlyDealt(data.deck.id));
  const [revealing, setRevealing] = useState(dealt);
  // Opened from its card on Ce soir: the card grows into the top one (ZoomHero), on first open and on coming back.
  const deckId = data.deck.id;
  const [zoom, setZoom] = useState<{ card: ZoomCard; dir: 'grow' | 'shrink' } | null>(() => {
    const card = !dealt && !still ? pendingOpening(deckId) : null;
    return card ? { card, dir: 'grow' } : null;
  });
  // Each opening from the card: what rises in afterwards starts over (keys).
  const [visit, setVisit] = useState(0);
  const focused = useIsFocused();
  const [wasFocused, setWasFocused] = useState(focused);
  if (focused !== wasFocused) {
    setWasFocused(focused);
    const card = focused && !still ? pendingOpening(deckId) : null;
    if (card) {
      setZoom({ card, dir: 'grow' });
      setVisit((v) => v + 1);
    }
  }
  const growing = zoom?.dir === 'grow';
  useEffect(() => {
    if (!growing) return;
    takeOpening(deckId);
    const timer = setTimeout(() => setZoom(null), ZOOM.grow);
    return () => clearTimeout(timer);
  }, [growing, visit, deckId]);
  const [tuckId] = useState(() => ((dealt || zoom) && !still ? stack[1]?.recipe_id ?? null : null));
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  // The card area's place in the window, against which the card on Ce soir was measured.
  const areaRef = useRef<ComponentRef<typeof View>>(null);
  const [areaAt, setAreaAt] = useState<{ x: number; y: number } | null>(null);
  const away = useSharedValue(0);
  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => setRevealing(false), still ? DEAL.calmFade : DEAL.reveal);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hero = revealing && !still ? top : null;
  // What rises in after the turn (the progress bar, the buttons); with reduced motion, the card too, just fading.
  // Opened from Ce soir (Start / Continue swiping): the cards come up into place and the rest rises in after them.
  const entering = !dealt && !still && !zoom && visit === 0;
  const rise = dealt && visit === 0 ? (still ? 'fade' : 'rise') : entering || growing ? 'rise' : null;
  const riseAt = dealt && visit === 0 ? (still ? 0 : DEAL.riseAt) : growing ? ZOOM.riseAt : ENTER.riseAt;
  const riseFor = dealt && visit === 0 ? (still ? DEAL.calmFade : DEAL.rise) : ENTER.rise;

  // Ce soir in the tab bar: back into the card first, the rest fading, then Ce soir comes in around it.
  const leaveState = useRef({ still, expanded, covered, areaAt, top });
  const later = useTimeouts();
  useEffect(() => {
    leaveState.current = { still, expanded, covered, areaAt, top };
  });
  useEffect(() => setDeckLeaver((go) => {
    const card = cardOf(deckId);
    const now = leaveState.current;
    // From the picks over it: they leave to the right, uncovering Ce soir.
    if (now.covered) {
      slideNext(now.still);
      return go();
    }
    if (now.still || now.expanded || !card || !now.areaAt || !now.top) return go();
    setZoom({ card, dir: 'shrink' });
    away.set(withTiming(1, { duration: ZOOM.away }));
    later(() => {
      crossfadeNext();
      go();
      // Hidden by now: as it was, for next time.
      later(() => {
        setZoom(null);
        away.set(0);
      }, 400);
    }, ZOOM.shrink);
  }), [deckId, away, later]);
  const zoomFrom = zoom && areaAt
    ? { ...zoom.card, x: zoom.card.x - areaAt.x, y: zoom.card.y - areaAt.y }
    : null;
  const zoomHero = zoomFrom ? top : null;

  // A choice (or undo) made on the recipe sheet waits for the sheet to slide down, then the card goes.
  const afterClose = useRef<(() => void) | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
    const run = afterClose.current;
    afterClose.current = null;
    run?.();
  };
  const closeThen = (run: () => void) => {
    if (afterClose.current) return;
    afterClose.current = run;
    setExpanded(false);
    closeTimer.current = setTimeout(flushClose, SHEET_CLOSE_MS);
  };
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  // Fetch every card's photo up front, so each card shows at once when it comes to the top.
  useEffect(() => {
    const urls = data.cards.map((x) => photoUrl(x.recipe.image_path)).filter((u): u is string => !!u);
    if (urls.length) void Image.prefetch(urls, 'disk').catch(() => undefined);
  }, [data.cards]);

  const people = [userId!, ...partners.map((p) => p.user_id)].filter((id) => data.deck.who_eating.includes(id))
    .map(memberPerson);

  // Drawn back to front: the one peeking, the top one, the one leaving over them.
  const shown: [DeckCard, Role][] = [
    ...stack.slice(0, 2).map((x, k): [DeckCard, Role] => [x, k === 0 ? 'top' : 'peek']),
    ...(leaving ? remaining.filter((x) => x.recipe_id === leaving.id).map((x): [DeckCard, Role] => [x, 'leaving']) : []),
  ];
  const order: Role[] = ['peek', 'top', 'leaving'];
  shown.sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]));

  const progress = t('swipe.progress', { n: Math.min(done + 1, total), total });

  return (
    <Screen tabs scroll={false} contentStyle={{ gap: space(5) }}>
      <Away away={away} style={{ marginBottom: -space(5) }}>
        <DealIn key={`head-${visit}`} mode={growing ? 'rise' : null} delay={riseAt} duration={riseFor}>
          <TabHeader overline={hero ? <DealOverline progress={progress} /> : progress}
            title={eveningName(data.deck.for_date, todayIn(household!.timezone))} right={onPicks && likes > 0
              ? <PicksButton n={likes} onPress={onPicks} /> : <AvatarPair people={people} />} />
        </DealIn>
      </Away>
      <Away away={away}>
        <DealIn key={`bar-${visit}`} mode={rise} delay={riseAt} duration={riseFor}>
          <SegmentBar total={data.cards.length} done={done} />
        </DealIn>
      </Away>

      <DealIn mode={still && dealt ? 'fade' : entering ? 'enter' : null} duration={entering ? ENTER.cards : DEAL.calmFade} style={{ flex: 1, minHeight: 300 }}>
        <View ref={areaRef} style={{ flex: 1 }} onLayout={(e) => {
          setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });
          areaRef.current?.measureInWindow((x, y) => setAreaAt({ x, y }));
        }}>
          <Away away={away} style={StyleSheet.absoluteFill}>
            {shown.map(([card, role]) => (
              // The revealed card stays hidden under the hero until it has turned over; the one behind tucks in.
              <DealIn key={role === 'peek' ? `${card.recipe_id}-${visit}` : card.recipe_id}
                mode={card.recipe_id === tuckId || (growing && role === 'peek') ? 'tuck' : null}
                delay={growing ? ZOOM.tuckAt : DEAL.tuckDelay} duration={DEAL.tuck}
                pointerEvents="box-none" hidden={hero?.recipe_id === card.recipe_id || zoomHero?.recipe_id === card.recipe_id}
                style={StyleSheet.absoluteFill}>
                <SwipeCard card={card} role={role} leaving={role === 'leaving' ? leaving : null}
                  returnFrom={role === 'top' && returning?.id === card.recipe_id ? returning.verdict : null}
                  pull={pull} data={data} details={details} onVerdict={decide} onOpen={() => !afterClose.current && setExpanded(true)} />
              </DealIn>
            ))}
          </Away>
          {hero && area && <DealHero card={hero} data={data} details={details} area={area} />}
          {zoomHero && zoomFrom && area && (
            <ZoomHero key={`${zoom!.dir}-${visit}`} card={zoomHero} data={data} details={details} from={zoomFrom} area={area} dir={zoom!.dir} />
          )}
        </View>
      </DealIn>

      <Away away={away}>
        <DealIn key={`actions-${visit}`} mode={rise} delay={riseAt} duration={riseFor}>
          <Actions onDecide={decide} onUndo={() => void undo()} canUndo={canUndo} />
        </DealIn>
      </Away>

      {top && (
        <ExpandedRecipe open={expanded} onClose={() => setExpanded(false)} onDismiss={flushClose}
          id={top.recipe_id} preview={top.recipe} table={{ eaters: data.deck.who_eating, extra: data.deck.extra_eaters, guests: data.deck.guests }}
          badge={<Badge card={top} data={data} inline />}
          actions={<Actions onDecide={(v) => closeThen(() => decide(v))} onUndo={() => closeThen(() => void undo())} canUndo={canUndo} />} />
      )}
    </Screen>
  );
}

/** "My picks · 4": a soft pill that comes in with the first like. */
function PicksButton({ n, onPress }: { n: number; onPress: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(200)}>
      <Press onPress={onPress} hitSlop={4}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), height: 40, paddingHorizontal: space(5), borderRadius: radius.full, backgroundColor: c['accent-soft'] }}>
        <Icon name="heart" size={17} filled color={c.accent} />
        <T v="callout" color="accent-strong" weight="600">{t('picks.mine', { n })}</T>
      </Press>
    </Animated.View>
  );
}

/** The overline during the reveal: "Shuffling…" gives way to "1 of 15". */
function DealOverline({ progress }: { progress: string }) {
  const { t } = useI18n();
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withDelay(DEAL.overlineAt, withTiming(1, { duration: 200 })));
  }, [p]);
  const out = useAnimatedStyle(() => ({ opacity: 1 - p.get() }));
  const into = useAnimatedStyle(() => ({ opacity: p.get() }));
  const line = (s: string) => <T v="callout" color="muted" weight="500" numberOfLines={1} style={{ fontSize: 15 }}>{s}</T>;
  return (
    <View>
      <Animated.View style={out}>{line(t('tonight.dealing'))}</Animated.View>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: 240 }, into]}>{line(progress)}</Animated.View>
    </View>
  );
}
