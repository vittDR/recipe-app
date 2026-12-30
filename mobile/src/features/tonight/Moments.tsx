// The deck's two endings, full screen over the tab bar:
// "It's decided!" with the dish, and "No match"
// with a new deck. They show in a Modal while the deck route is focused, so
// opening the recipe or going back to Ce soir takes them away.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, ScrollView, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { DeckData } from '@shared/lib/deckData.ts';
import { dealDeck, settingsOfDeck } from '@shared/lib/deckOptions.ts';
import { useEveningHome } from '@shared/lib/plan.ts';
import { isMyDeck, useOtherPicks } from '@shared/lib/picks.ts';
import { useSuggestions } from '@shared/lib/suggestions.ts';
import { deckTable, fetchPortion, type Portion } from '@shared/lib/portion.ts';
import { loadRecipeLines } from '@shared/lib/products.ts';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@shared/lib/types.ts';
import { AvatarPair, Button, IconButton, RecipePhoto, T, toast } from '@/components/ui.tsx';
import { AddToListSheet, loadProposals } from '@/features/groceries/AddToListSheet.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { AnimateIn } from '@/components/AnimateIn.tsx';
import { success } from '@/lib/haptics.ts';
import { useStill } from '@/lib/motion.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { NoMatchArt } from './DeckArt.tsx';
import { PlanPicksSheet } from './Picks.tsx';

/** Matches whose moment has come in once: coming back to it (from the recipe) it's simply there. */
const entered = new Set<string>();

/**
 * The match coming in, the first time: the people, then top to bottom, the
 * title, the dish card (the moment: it rises from below, lands with a little
 * overshoot and settles at its tilt) and the buttons. Times in ms from when the
 * moment shows, after the swipe screen has drawn back (DeckScreen.tsx).
 */
const AT = { head: 100, title: 200, card: 340, actions: 670, step: 60 };
/** Lands with a small overshoot. */
const CARD_SPRING = { damping: 13, stiffness: 170, mass: 1 };
/** About when the card has landed: the success haptic. */
const CARD_LANDS = AT.card + 280;

type EnterKind = 'rise' | 'title' | 'fade' | 'card';

/** One element of the match coming in; with `play` false it's simply there. Reduced motion: a plain fade. */
function Enter({ play, at, kind = 'rise', style, children }: {
  play: boolean; at: number; kind?: EnterKind; style?: StyleProp<ViewStyle>; children?: ReactNode;
}) {
  const still = useStill();
  const run = () => still ? withTiming(1, { duration: 250 })
    : kind === 'card' ? withSpring(1, CARD_SPRING)
      : withTiming(1, { duration: 360, easing: Easing.bezier(0.2, 0.9, 0.3, 1) });
  return (
    <AnimateIn pose={still ? 'fade' : kind === 'rise' ? 'lift' : kind} play={play} delay={at} run={run} style={style}>
      {children}
    </AnimateIn>
  );
}

/** How long a moment takes to slide away (leaving). */
const LEAVE_MS = 320;

/**
 * A full-screen moment on paper, over the tab bar. `entering`: its content
 * brings itself in, no fade. `leaving`: it stays up and slides away to the
 * right, like a swipe back, uncovering the screen already navigated to under
 * it (the modal is transparent), then `onLeft`. Reduced motion: it fades.
 */
function Moment({ visible, onClose, entering = false, leaving = false, onLeft, children }: {
  visible: boolean; onClose: () => void; entering?: boolean; leaving?: boolean; onLeft?: () => void; children: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const still = useStill();
  const p = useSharedValue(0);
  /** Slid away: it goes without a fade. */
  const [slid, setSlid] = useState(false);
  if (slid && visible && !leaving) setSlid(false);
  useEffect(() => {
    if (!leaving) return;
    p.set(withTiming(1, { duration: LEAVE_MS, easing: Easing.bezier(0.4, 0, 0.2, 1) }));
    const timer = setTimeout(() => {
      setSlid(true);
      onLeft?.();
    }, LEAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, p]);
  // Back in place for the next time it shows (coming back to the deck).
  useEffect(() => {
    if (visible && !leaving) p.set(0);
  }, [visible, leaving, p]);
  const slide = useAnimatedStyle(() => (still
    ? { opacity: 1 - p.get() }
    : { transform: [{ translateX: p.get() * width }] }));
  return (
    // Gone at once after leaving: it has already slid out of sight.
    <Modal transparent visible={visible || leaving} animationType={entering || slid ? 'none' : 'fade'} onRequestClose={onClose}
      statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[{ flex: 1, backgroundColor: c.paper, overflow: 'hidden' }, slide]}>
        <ScrollView contentContainerStyle={{
          flexGrow: 1, gap: space(6), paddingTop: insets.top, paddingHorizontal: space(7), paddingBottom: insets.bottom + space(9),
        }}>
          {children}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/**
 * The match moment. × goes to the decided home: nothing forces cooking now.
 * The main action sends what isn't at home to the list.
 */
export function MatchView({ data, visible, settling = false, onMatches }: {
  data: DeckData; visible: boolean;
  /** Decided here, on its way to the server: the dinner isn't in the plan yet. */
  settling?: boolean;
  /** A shared deck: opens its matches, to suggest another or plan the others. */
  onMatches: () => void;
}) {
  const { t, tn, locale } = useI18n();
  const { c, shadow } = useTheme();
  const { userId, household, members, memberPerson } = useSession();
  const router = useRouter();
  const recipeId = data.deck.matched_recipe_id!;
  const home = useEveningHome(data.deck.for_date);
  const card = data.cards.find((x) => x.recipe_id === recipeId);
  const [sheet, setSheet] = useState(false);
  // What else was liked: in a deck for one, planned from here; in a shared one, seen on the
  // matches screen (not while a suggestion waits for its answer, which is on Ce soir).
  const alone = isMyDeck(data.deck, userId);
  const others = useOtherPicks(!settling && data.deck.who_eating.includes(userId!) ? data.deck : null);
  const { ready, open: suggested } = useSuggestions(settling ? null : data.deck);
  const [planning, setPlanning] = useState(false);
  const key = `${data.deck.id}:${recipeId}`;
  const [enter] = useState(() => !entered.has(key));
  const play = enter && visible;
  // Once it has come in, it fades like the other moments when it goes and comes back.
  const [entering, setEntering] = useState(enter);
  // A little celebration as the card lands.
  useEffect(() => {
    if (!play) return;
    entered.add(key);
    const timer = setTimeout(() => {
      setEntering(false);
      success();
    }, CARD_LANDS);
    return () => clearTimeout(timer);
  }, [play, key]);
  const { data: match, error: matchError } = useLive<{
    recipe: Recipe; ingredients: RecipeIngredient[]; portion: Portion | null; matches: string[]; missing: number; mutual: boolean; mealId: string | null;
  }>(settling ? null : `match:${data.deck.id}:${recipeId}`, async () => {
    const [r, ings, m, meal] = await Promise.all([
      card ? Promise.resolve({ data: card.recipe, error: null }) : supabase.from('recipes').select('*').eq('id', recipeId).single(),
      loadRecipeLines(recipeId),
      supabase.rpc('deck_matches', { p_deck: data.deck.id }),
      supabase.from('meals').select('id').eq('deck_id', data.deck.id).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = ings;
    const [proposals, portion] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients, { userId: userId!, householdId: household!.id, members }, deckTable(data.deck)),
    ]);
    const matches = ((must(m) ?? []) as { recipe_id: string }[]).map((x) => x.recipe_id);
    return {
      recipe,
      ingredients,
      portion,
      matches,
      missing: proposals.filter((x) => x.add).length,
      mealId: (must(meal) as { id: string } | null)?.id ?? null,
      // A recipe everyone said yes to; only decks settled by the old tie-break (removed) can be otherwise.
      mutual: data.deck.who_eating.length === 1 || matches.includes(recipeId),
    };
  });
  // Not loaded (offline): the card's recipe still shows; say the rest couldn't load.
  useEffect(() => { if (matchError && !match) toast(t('app.error')); }, [matchError, match, t]);
  const recipe = match?.recipe ?? card?.recipe ?? null;
  const portion = match?.portion ?? null;
  const listMeals = useMemo(() => (match ? [{
    recipe: match.recipe, ingredients: match.ingredients, potServings: match.portion?.pot_servings, potFactors: match.portion?.pot_factors, mealId: match.mealId ?? undefined,
  }] : []), [match]);

  const eaters = [userId!, ...data.deck.who_eating.filter((u) => u !== userId)];
  const insets = useSafeAreaInsets();
  const said = !match || match.mutual
    ? eaters.length === 1 ? t('match.youYes') : eaters.length === 2 ? t('match.bothYes') : t('match.allYes')
    : t('match.pickedTogether');
  const goHome = () => router.navigate(home);
  // After the groceries, in turn: the sheet has gone (AddToListSheet's onAdded),
  // Ce soir comes in under the moment, then the moment slides away.
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    setLeaving(true);
    goHome();
  };

  if (!recipe) return null;
  return (
    <Moment visible={visible} onClose={goHome} entering={entering} leaving={leaving} onLeft={() => setLeaving(false)}>
      {/* Absolute ignores the scroll padding: clear the status bar and Dynamic Island ourselves. */}
      <Enter play={play} at={AT.head} kind="fade" style={{ position: 'absolute', top: insets.top + space(2), right: space(5), zIndex: 1 }}>
        <IconButton name="x" filled label={t('app.close')} onPress={goHome} />
      </Enter>

      <View style={{ alignItems: 'center', gap: space(2), marginTop: space(10) + 50 }}>
        <Enter play={play} at={AT.head} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <AvatarPair people={eaters.map(memberPerson)} />
          <T v="callout" color="muted">{said}</T>
        </Enter>
        <Enter play={play} at={AT.title} kind="title">
          <T v="title-l" center accessibilityRole="header">{t('match.decided')}</T>
        </Enter>
      </View>

      {/* The tilt is the landing's end: Enter turns it in. */}
      <Enter play={play} at={AT.card} kind="card" style={{ borderRadius: radius.xl, backgroundColor: c.surface, boxShadow: shadow.card }}>
        <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: c.surface }}>
          <RecipePhoto recipe={recipe} emojiSize={64} style={{ height: 220 }} />
          <View style={{ gap: space(4), paddingTop: space(5), paddingHorizontal: space(6), paddingBottom: space(6) }}>
            <T v="title-s">{recipeTitle(recipe, locale)}</T>
            <RecipeFacts recipe={recipe} plate={portion} max={3} />
          </View>
        </View>
      </Enter>

      <View style={{ marginTop: 'auto', alignItems: 'center', gap: space(4) }}>
        {/* Shown with the rest, before the pantry check lands; most matches miss something.
            A tap before then opens the sheet once it has the ingredients. */}
        <Enter play={play} at={AT.actions} style={{ alignSelf: 'stretch', alignItems: 'center' }}>
          {match && match.missing === 0
            ? <T v="callout" color="sage-strong" center>{t('match.nothingMissing')}</T>
            : <Button block icon="basket" onPress={() => setSheet(true)}>{t('match.addIngredients')}</Button>}
        </Enter>
        <Enter play={play} at={AT.actions + AT.step} style={{ alignSelf: 'stretch' }}>
          <Button block variant="secondary" onPress={() => router.push(`/recipes/${recipe.id}`)}>{t('match.viewRecipe')}</Button>
        </Enter>
        {others.picks.length > 0 && ready && !suggested && (
          <Enter play={play} at={AT.actions + 2 * AT.step} style={{ alignSelf: 'stretch' }}>
            <Button block variant="text" onPress={alone ? () => setPlanning(true) : onMatches}>
              {tn(alone ? 'picks.planOthers' : 'matches.see', others.picks.length)}
            </Button>
          </Enter>
        )}
      </View>

      {/* Once the groceries are sorted, the evening is decided: back to Ce soir. */}
      <AddToListSheet open={sheet && !!match} onClose={() => setSheet(false)} onAdded={leave} meals={listMeals} />
      <PlanPicksSheet open={planning} onClose={() => setPlanning(false)} picks={others.picks} onPlanned={others.reload} />
    </Moment>
  );
}

/**
 * No veto, no tie-break: nobody agreed, so deal a new deck with the same
 * settings. The server leaves this deck's cards out and leans towards what
 * anyone liked in it.
 */
export function NoMatchView({ data, visible, saved }: {
  data: DeckData; visible: boolean;
  /** Resolves once the last swipes are saved: the server closes this deck with them. */
  saved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const { household, userId } = useSession();
  const router = useRouter();
  const save = useSave();
  const [dealing, setDealing] = useState(false);
  const { deck } = data;
  const alone = isMyDeck(deck, userId);
  const home = useEveningHome(deck.for_date);

  const deal = async () => {
    setDealing(true);
    try {
      await saved();
      const id = await dealDeck(settingsOfDeck(deck), deck.for_date);
      setDealing(false);
      router.setParams({ id });
    } catch {
      setDealing(false);
      router.navigate(home);
    }
  };

  // Not tonight: the evening is off on This week, and Ce soir moves on.
  const skip = async () => {
    await save(supabase.from('plan_dates').upsert({ household_id: household!.id, for_date: deck.for_date, cook_at_home: false }));
    router.navigate(home);
  };

  return (
    <Moment visible={visible} onClose={() => router.navigate(home)}>
      <View style={{ alignItems: 'center', gap: space(2), marginTop: 120 }}>
        {/* The two cards Ce soir showed for this deck. */}
        <NoMatchArt deckId={deck.id} mood={deck.mood} diet={data.diet} />
        <T v="title-m" center accessibilityRole="header">{t(alone ? 'noMatch.soloTitle' : 'noMatch.title')}</T>
        <T v="callout" color="muted" center style={{ maxWidth: 300 }}>{t(alone ? 'noMatch.soloSubtitle' : 'noMatch.subtitle')}</T>
      </View>
      <View style={{ marginTop: 'auto', alignItems: 'center', gap: space(4) }}>
        <Button block disabled={dealing} onPress={() => void deal()}>{dealing ? t('tonight.dealing') : t('noMatch.deal')}</Button>
        <Button variant="text" onPress={() => void skip()}>{t('noMatch.notTonight')}</Button>
      </View>
    </Moment>
  );
}
