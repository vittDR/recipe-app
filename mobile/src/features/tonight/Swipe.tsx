// Swiping a deck (web/src/screens/deck/Swipe.tsx): one card on top, the next
// peeking behind. Drag right for yes, left to pass, up for a must-have, or
// use the buttons; undo takes back the last choice (undo_swipe()). Tapping a
// card opens the full recipe, with the same buttons. Each choice saves in the
// background, one at a time and in order; a failed save brings its card back.
// The order, the save/undo queue, the card details and badges are shared with
// the web app (@web/lib/swipeQueue.ts, @web/lib/deckData.ts); the card's
// physics are useSwipeCard.ts (also the taste quiz's).
import { useEffect } from 'react';
import { Modal, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { todayIn } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { type CardDetails, type DeckData, useCardBadge, useCardDetails } from '@web/lib/deckData.ts';
import { useEveningName } from '@web/lib/plan.ts';
import { groupIngredients } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import { type Leaving, SWIPE_UP, SWIPE_X, useSwipeDeck } from '@web/lib/swipeQueue.ts';
import type { DeckCard, Verdict } from '@web/lib/types.ts';
import { AvatarPair, Icon, Press, RecipePhoto, Screen, T, TabHeader, photoUrl, toast, type IconName } from '@/components/ui.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { GlassBadge } from './parts.tsx';
import { useSwipeCard } from './useSwipeCard.ts';

/** The action row's height, kept clear under the expanded recipe. */
export const ACTIONS_H = 62 + 2 * space(8);

/** The badge: a partner's must-have gets the star. */
function Badge({ card, data, inline }: { card: DeckCard; data: DeckData; inline?: boolean }) {
  const badge = useCardBadge(card, data);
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

export function SwipeView({ data, onDone }: { data: DeckData; onDone: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, household, partners, memberName, memberColor } = useSession();
  const eveningName = useEveningName();
  const details = useCardDetails(data);
  const pull = useSharedValue(0);
  const { remaining, stack, top, total, done, leaving, returning, expanded, setExpanded, decide: send, undo, canUndo } = useSwipeDeck(data, {
    onDone,
    onError: () => toast(t('app.error')),
    onDecide: (verdict) => {
      if (verdict === 'must') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      else void Haptics.impactAsync(verdict === 'yes' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    },
    onUndo: () => void Haptics.selectionAsync().catch(() => undefined),
  });
  const decide = (verdict: Verdict) => {
    if (send(verdict)) pull.set(0);
  };

  // Fetch every card's photo up front, so each card shows at once when it comes to the top.
  useEffect(() => {
    const urls = data.cards.map((x) => photoUrl(x.recipe.image_path)).filter((u): u is string => !!u);
    if (urls.length) void Image.prefetch(urls, 'disk').catch(() => undefined);
  }, [data.cards]);

  const people = [userId!, ...partners.map((p) => p.user_id)].filter((id) => data.deck.who_eating.includes(id))
    .map((id) => ({ id, name: memberName(id), color: memberColor(id) }));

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
            returnFrom={role === 'top' && returning?.id === card.recipe_id ? returning.verdict : null}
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
