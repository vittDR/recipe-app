// Swiping a deck (web/src/screens/deck/Swipe.tsx): one card on top, the next
// peeking behind. Drag right for yes, left to pass, up for a must-have, or
// use the buttons; undo takes back the last choice (undo_swipe()). Tapping a
// card opens the full recipe, with the same buttons. Each choice saves in the
// background, one at a time and in order; a failed save brings its card back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, interpolate, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { ListProposal } from '@logic/groceries.ts';
import { todayIn, useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { DeckData } from '@web/lib/deckData.ts';
import { useEveningName } from '@web/lib/plan.ts';
import { groupIngredients, INGREDIENT_SELECT } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { DeckCard, RecipeIngredient, Verdict } from '@web/lib/types.ts';
import { AvatarPair, Icon, Press, RecipePhoto, Screen, T, TabHeader, photoUrl, toast, type IconName } from '@/components/ui.tsx';
import { loadProposalsMany } from '@/features/groceries/AddToListSheet.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { GlassBadge } from './parts.tsx';

export const SWIPE_X = 100;
export const SWIPE_UP = 120;
const SAVE_TIMEOUT_MS = 15_000;
/** How long a card takes to leave. */
export const LEAVE_MS = 300;
export const FAV_MS = 780;
const SAVE_RETRIES = 2;
/** The action row's height, kept clear under the expanded recipe. */
export const ACTIONS_H = 62 + 2 * space(8);

/** Aborts a request that hangs, so a stalled connection fails fast and is retried. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

/** Every card's ingredients, and which are probably at home. */
interface CardDetails {
  ingredients: Map<string, RecipeIngredient[]>;
  atHome: Map<string, Set<string>>;
}

function useCardDetails(data: DeckData) {
  const { household } = useSession();
  return useLive<CardDetails>(`deck-details:${data.deck.id}`, async () => {
    const ids = data.cards.map((c) => c.recipe_id);
    const rows = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).in('recipe_id', ids).order('position')) as RecipeIngredient[];
    const per = ids.map((id) => rows.filter((r) => r.recipe_id === id));
    const proposals = await loadProposalsMany(household!.id, per);
    const home = (ps: ListProposal<RecipeIngredient>[]) => new Set(ps.filter((p) => !p.add).map((p) => p.ingredient.id));
    return {
      ingredients: new Map(ids.map((id, k) => [id, per[k]])),
      atHome: new Map(ids.map((id, k) => [id, home(proposals[k])])),
    };
  }).data;
}

/** The one glass badge a card may carry. */
function useBadge(card: DeckCard, data: DeckData): string | null {
  const { t } = useI18n();
  const { userId, memberName } = useSession();
  // A partner's must-have says it loudest: "{name} wants this".
  const who = data.partnerMusts.get(card.recipe_id);
  if (who?.length) {
    return who.length === 1
      ? t('swipe.partnerWants', { name: memberName(who[0]) })
      : t('swipe.partnersWant', { names: who.map(memberName).join(' & ') });
  }
  // The deck's tier says it best when it has something to say (logic/deck.ts).
  if (card.reason === 'treat') return t('swipe.treat');
  if (card.reason === 'wildcard') return t('swipe.wildcard');
  if (card.reason === 'season') return t('swipe.inSeason');
  if (card.reason === 'favorite') return t('swipe.favorite');
  if (card.reason === 'adjustable') return t('swipe.adjustable');
  if (card.reason?.startsWith('leans:')) {
    const id = card.reason.slice(6);
    return id === userId ? t('swipe.leansYou') : t('swipe.leansPartner', { name: memberName(id) });
  }
  const shared = data.deck.who_eating.length > 1;
  const fitsMe = data.fits.get(card.recipe_id)?.get(userId!) ?? data.portions.get(card.recipe_id)?.fits;
  if (shared) return card.fits_all ? t('swipe.perfectBoth') : null;
  return fitsMe ? t('swipe.perfectYou') : null;
}

/** The badge: a partner's must-have gets the star. */
function Badge({ card, data, inline }: { card: DeckCard; data: DeckData; inline?: boolean }) {
  const badge = useBadge(card, data);
  if (!badge) return null;
  // Inline: placed by the recipe page (bottom left of its photo).
  const style = inline ? { position: 'relative' as const, top: 0, left: 0, alignSelf: 'flex-start' as const } : undefined;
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

function CardFace({ card, data, details }: { card: DeckCard; data: DeckData; details: CardDetails | null }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const r = card.recipe;
  const portion = data.portions.get(card.recipe_id);
  const plate = portion?.kcal != null ? { kcal: portion.kcal, protein_g: portion.protein_g ?? 0 } : null;
  const lines = details ? groupIngredients(details.ingredients.get(card.recipe_id) ?? []) : [];
  const home = details?.atHome.get(card.recipe_id);
  const homeCount = home ? lines.filter((g) => g.some((l) => home.has(l.id))).length : 0;
  return (
    <>
      <View style={{ flex: 1, minHeight: 120 }}>
        <RecipePhoto recipe={r} emojiSize={72} style={{ flex: 1 }} />
        <Badge card={card} data={data} />
      </View>
      <View style={{ gap: space(4), padding: space(6) }}>
        <T v="title-s" numberOfLines={2}>{recipeTitle(r, locale)}</T>
        <RecipeFacts recipe={r} plate={plate} />
        {homeCount > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <Icon name="home" size={18} color={c['sage-strong']} />
            <T v="callout" color="sage-strong" weight="600" style={{ flex: 1 }}>{t('swipe.atHome', { home: homeCount, n: lines.length })}</T>
          </View>
        )}
      </View>
    </>
  );
}

type Role = 'top' | 'peek' | 'leaving';

interface Leaving { id: string; verdict: Verdict }

/**
 * One card of the stack. On top it follows the finger (a pan; a tap opens
 * it); leaving, it is thrown off the way it went (a must-have lifts, glows
 * gold and flies up); peeking, it rises as the top card is dragged.
 */
function SwipeCard({ card, role, leaving, returnFrom, pull, data, details, onVerdict, onOpen }: {
  card: DeckCard;
  role: Role;
  leaving: Leaving | null;
  /** Undo brought it back: it flies in from where it left. */
  returnFrom: { x: number; y: number } | null;
  /** How far the top card is towards a verdict, 0..1 (the card behind rises with it). */
  pull: SharedValue<number>;
  data: DeckData;
  details: CardDetails | null;
  onVerdict: (v: Verdict) => void;
  onOpen: () => void;
}) {
  const { c, shadow } = useTheme();
  const { width, height } = useWindowDimensions();
  const x = useSharedValue(returnFrom?.x ?? 0);
  const y = useSharedValue(returnFrom?.y ?? 0);
  // 1 while it can tilt with the drag; a must-have straightens as it lifts.
  const tilt = useSharedValue(1);
  const lift = useSharedValue(1);
  // Peeking: 0, on top: 1.
  const risen = useSharedValue(role === 'peek' ? 0 : 1);
  const wanted = data.partnerMusts.has(card.recipe_id);

  // Undo: flies back in from where it went, settling with a little give.
  useEffect(() => {
    if (!returnFrom) return;
    x.set(withSpring(0, { damping: 14, stiffness: 140 }));
    y.set(withSpring(0, { damping: 14, stiffness: 140 }));
  }, [returnFrom, x, y]);

  useEffect(() => {
    if (role === 'peek') risen.set(0);
    else risen.set(withTiming(1, { duration: 300, easing: Easing.bezier(0.2, 0.8, 0.3, 1) }));
  }, [role, risen]);

  // Leaving: thrown off the way it was dragged, or straight out when a button sent it.
  const verdict = role === 'leaving' ? leaving?.verdict : undefined;
  useEffect(() => {
    if (!verdict) return;
    if (verdict === 'must') {
      const fx = x.get();
      const fy = y.get();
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
    const sign = verdict === 'yes' ? 1 : -1;
    const fx = x.get();
    const fy = y.get();
    const tx = sign * (width * 1.15 + 120);
    // Keep the angle of the throw, a little upward when there was none.
    const ty = Math.abs(fx) > 1 ? Math.max(-height / 2, Math.min(height / 2, (fy * tx) / fx)) : -40;
    const throwing = { duration: 320, easing: Easing.bezier(0.2, 0.7, 0.3, 1) };
    x.set(withTiming(tx, throwing));
    y.set(withTiming(ty, throwing));
  }, [verdict, x, y, tilt, lift, width, height]);

  const isTop = role === 'top';
  const pan = Gesture.Pan()
    .enabled(isTop)
    .onUpdate((e) => {
      x.set(e.translationX);
      y.set(e.translationY);
      pull.set(Math.min(1, Math.max(Math.abs(e.translationX) / SWIPE_X, -e.translationY / SWIPE_UP, 0)));
    })
    .onEnd((e) => {
      pull.set(withTiming(0, { duration: 200 }));
      const dx = e.translationX;
      const dy = e.translationY;
      if (dy < -SWIPE_UP && Math.abs(dx) < 60) scheduleOnRN(onVerdict, 'must');
      else if (dx > SWIPE_X) scheduleOnRN(onVerdict, 'yes');
      else if (dx < -SWIPE_X) scheduleOnRN(onVerdict, 'pass');
      else {
        // Let go short of a verdict: springs back with a touch of overshoot.
        x.set(withSpring(0, { damping: 14, stiffness: 160 }));
        y.set(withSpring(0, { damping: 14, stiffness: 160 }));
      }
    });
  const tap = Gesture.Tap().enabled(isTop).onEnd(() => scheduleOnRN(onOpen));
  const gesture = Gesture.Exclusive(pan, tap);

  const style = useAnimatedStyle(() => {
    const r = risen.get();
    const p = pull.get();
    // The card behind: lower and smaller, rising as the top card is dragged.
    const peekY = 10 - 6 * p;
    const peekScale = 0.95 + 0.03 * p;
    return {
      transform: [
        { translateX: x.get() },
        { translateY: y.get() + interpolate(r, [0, 1], [peekY, 0]) },
        { rotate: `${(x.get() / 20) * tilt.get()}deg` },
        { scale: interpolate(r, [0, 1], [peekScale, 1]) * lift.get() },
      ],
    };
  });
  const face = useAnimatedStyle(() => ({ opacity: risen.get() }));

  const glow = wanted || verdict === 'must'
    ? `0 0 0 2px ${c.star}, 0 0 28px ${c.star}, ${shadow.raised}`
    : role === 'peek' ? undefined : shadow.raised;
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View accessibilityElementsHidden={!isTop} importantForAccessibility={isTop ? 'auto' : 'no-hide-descendants'}
        style={[{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius['2xl'],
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

/** Where a card went for a verdict, for undo to bring it back from. */
export function offFor(verdict: Verdict, width: number, height: number) {
  if (verdict === 'must') return { x: 0, y: -height * 1.15 };
  const sign = verdict === 'yes' ? 1 : -1;
  return { x: sign * (width * 1.15 + 120), y: -40 };
}

const without = (s: Set<string>, id: string) => {
  const next = new Set(s);
  next.delete(id);
  return next;
};

export function SwipeView({ data, onDone }: { data: DeckData; onDone: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { userId, household, partners, memberName, memberColor } = useSession();
  const eveningName = useEveningName();
  const details = useCardDetails(data) ?? null;
  const [swiped, setSwiped] = useState<Set<string>>(() => new Set(data.mySwipes.map((s) => s.recipe_id)));
  // Choices made on this screen, newest last: what undo takes back (and which way it comes back from).
  const [history, setHistory] = useState<{ id: string; verdict: Verdict }[]>([]);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  // A card undo is bringing back, flying in from where it left.
  const [returning, setReturning] = useState<{ id: string; x: number; y: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const pull = useSharedValue(0);
  // Saves that failed: their card is already back, so undo must not take back another.
  const failed = useRef(new Set<string>());
  // The leave animations' timers, cleared if the screen closes mid-swipe.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending) clearTimeout(id);
    };
  }, []);

  // Fetch every card's photo up front, so each card shows at once when it comes to the top.
  useEffect(() => {
    const urls = data.cards.map((x) => photoUrl(x.recipe.image_path)).filter((u): u is string => !!u);
    if (urls.length) void Image.prefetch(urls, 'disk').catch(() => undefined);
  }, [data.cards]);

  // A partner's must-haves come first, in deck order.
  const ordered = useMemo(() => {
    const wanted = (x: DeckCard) => data.partnerMusts.has(x.recipe_id);
    return [...data.cards.filter(wanted), ...data.cards.filter((x) => !wanted(x))];
  }, [data.cards, data.partnerMusts]);
  // The card on top stays on top when a partner's must-have arrives mid-deck.
  const [pinned, setPinned] = useState<string | null>(null);
  let remaining = ordered.filter((x) => !swiped.has(x.recipe_id));
  const at = remaining.findIndex((x) => x.recipe_id === pinned);
  if (at > 0) remaining = [remaining[at], ...remaining.slice(0, at), ...remaining.slice(at + 1)];
  if ((remaining[0]?.recipe_id ?? null) !== pinned) setPinned(remaining[0]?.recipe_id ?? null);
  const total = data.cards.length;

  // Saves (and undos) run one at a time, in order: the server counts each member's
  // swipes to tell when they are done, and parallel inserts could each miss the other.
  const queue = useRef<Promise<void>>(Promise.resolve());

  /** Saves a verdict in the background; on failure the card comes back. */
  const save = (recipeId: string, verdict: Verdict): Promise<void> => {
    const run = queue.current.then(async () => {
      for (let attempt = 0; ; attempt++) {
        const { error: err } = await supabase.from('swipes')
          .insert({ deck_id: data.deck.id, recipe_id: recipeId, user_id: userId, verdict })
          .abortSignal(timeoutSignal(SAVE_TIMEOUT_MS));
        // A duplicate means this card was already swiped (e.g. on another device).
        if (!err || err.code === '23505') return;
        if (attempt === SAVE_RETRIES) throw err;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }).catch(() => {
      failed.current.add(recipeId);
      setSwiped((s) => without(s, recipeId));
      setHistory((h) => h.filter((x) => x.id !== recipeId));
      toast(t('app.error'));
    });
    queue.current = run;
    return run;
  };

  // While a card leaves, the one behind is already on top (it can be swiped at once).
  const stack = leaving ? remaining.filter((x) => x.recipe_id !== leaving.id) : remaining;
  const top = stack[0];
  const done = total - stack.length;

  const decide = (verdict: Verdict) => {
    if (!top || leaving) return;
    const id = top.recipe_id;
    setExpanded(false);
    setReturning(null);
    setLeaving({ id, verdict });
    pull.set(0);
    if (verdict === 'must') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    else void Haptics.impactAsync(verdict === 'yes' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    failed.current.delete(id);
    const saved = save(id, verdict);
    const last = remaining.length === 1;
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setSwiped((s) => new Set(s).add(id));
      setHistory((h) => [...h, { id, verdict }]);
      setLeaving(null);
      if (last) void saved.then(onDone);
    }, verdict === 'must' ? FAV_MS : LEAVE_MS);
    timers.current.add(timer);
  };

  const undo = async () => {
    const last = history.at(-1);
    if (!last || undoing || leaving) return;
    setUndoing(true);
    // Bring it back at once; the server catches up behind.
    setPinned(last.id);
    setHistory((h) => h.slice(0, -1));
    setSwiped((s) => without(s, last.id));
    setReturning({ id: last.id, ...offFor(last.verdict, width, height) });
    void Haptics.selectionAsync().catch(() => undefined);
    const run = queue.current.then(async (): Promise<{ back: unknown; error: unknown }> => {
      if (failed.current.has(last.id)) return { back: last.id, error: null };
      const { data: back, error } = await supabase.rpc('undo_swipe', { p_deck: data.deck.id });
      return { back, error };
    }).catch((error: unknown) => ({ back: null, error }));
    queue.current = run.then(() => undefined);
    const { back, error } = await run;
    setUndoing(false);
    if (error || !back) {
      setSwiped((s) => new Set(s).add(last.id));
      setHistory((h) => [...h, last]);
      setReturning(null);
      toast(t('app.error'));
      return;
    }
    if (back !== last.id) {
      // The server took back a different choice (made on another device): show that one instead.
      setSwiped((s) => without(new Set(s).add(last.id), back as string));
      setHistory((h) => [...h.filter((x) => x.id !== back), last]);
      setReturning(null);
      setPinned(back as string);
    }
  };

  const people = [userId!, ...partners.map((p) => p.user_id)].filter((id) => data.deck.who_eating.includes(id))
    .map((id) => ({ id, name: memberName(id), color: memberColor(id) }));
  const canUndo = history.length > 0 && !undoing && !leaving;

  // Drawn back to front: the one peeking, the top one, the one leaving over them.
  const shown: [DeckCard, Role][] = [
    ...stack.slice(0, 2).map((x, k): [DeckCard, Role] => [x, k === 0 ? 'top' : 'peek']),
    ...(leaving ? remaining.filter((x) => x.recipe_id === leaving.id).map((x): [DeckCard, Role] => [x, 'leaving']) : []),
  ];
  const order: Role[] = ['peek', 'top', 'leaving'];
  shown.sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]));

  return (
    <Screen tabs scroll={false} contentStyle={{ gap: space(5) }}>
      <View style={{ marginBottom: -space(5) }}>
        <TabHeader overline={t('swipe.progress', { n: Math.min(done + 1, total), total })}
          title={eveningName(data.deck.for_date, todayIn(household!.timezone))} right={<AvatarPair people={people} />} />
      </View>
      <View accessible={false} style={{ flexDirection: 'row', gap: space(1) }}>
        {data.cards.map((x, k) => (
          <View key={x.recipe_id} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k < done ? c.accent : c.line }} />
        ))}
      </View>

      <View style={{ flex: 1, minHeight: 300 }}>
        {shown.map(([card, role]) => (
          <SwipeCard key={card.recipe_id} card={card} role={role} leaving={role === 'leaving' ? leaving : null}
            returnFrom={role === 'top' && returning?.id === card.recipe_id ? returning : null}
            pull={pull} data={data} details={details} onVerdict={decide} onOpen={() => setExpanded(true)} />
        ))}
      </View>

      <Actions onDecide={decide} onUndo={() => void undo()} canUndo={canUndo} />

      <Modal visible={expanded && !!top} animationType="slide" onRequestClose={() => setExpanded(false)} statusBarTranslucent navigationBarTranslucent>
        {top && (
          <View style={{ flex: 1, backgroundColor: c.paper }} accessibilityLabel={recipeTitle(top.recipe, locale)}>
            {/* The same recipe page as from the Recipes tab, for this deck's eaters. */}
            <RecipeView id={top.recipe_id} preview={top.recipe} table={{ eaters: data.deck.who_eating, extra: data.deck.extra_eaters, guests: data.deck.guests }}
              bottomInset={ACTIONS_H}
              leading={(
                <Press onPress={() => setExpanded(false)} accessibilityLabel={t('swipe.collapse')}
                  style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.glass, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="caret" color={c.ink} />
                </Press>
              )}
              badge={<Badge card={top} data={data} inline />} />
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space(6), paddingBottom: insets.bottom + space(6), backgroundColor: c.paper }}>
              <Actions onDecide={decide} onUndo={() => { setExpanded(false); void undo(); }} canUndo={canUndo} />
            </View>
          </View>
        )}
      </Modal>
    </Screen>
  );
}
