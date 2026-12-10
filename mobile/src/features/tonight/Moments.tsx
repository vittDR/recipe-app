// The deck's two endings, full screen over the tab bar (web/src/screens/deck/
// Match.tsx and NoMatch.tsx): "It's decided!" with the dish, and "No match"
// with a new deck. They show in a Modal while the deck route is focused, so
// opening the recipe or going back to Ce soir takes them away.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { todayIn, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { callFunction, must, supabase } from '@platform/supabase';
import type { DeckData } from '@web/lib/deckData.ts';
import { eveningPath } from '@web/lib/plan.ts';
import { deckTable, fetchPortion, type Portion } from '@web/lib/portion.ts';
import { INGREDIENT_SELECT } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { AvatarPair, Button, IconButton, List, ListRow, RecipePhoto, Sheet, SheetHeader, T, toast } from '@/components/ui.tsx';
import { AddToListSheet, loadProposals } from '@/features/groceries/AddToListSheet.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { radius, space, useTheme, type Colors } from '@/theme/index.tsx';
import { NoMatchArt } from './DeckArt.tsx';
import { RowThumb } from './PickRecipeSheet.tsx';

/** Confetti around the title: positions (on a 390 pt wide screen) and colours are decoration only. */
const CONFETTI: { l: number; t: number; w: number; h: number; c: keyof Colors; r?: number; round?: boolean }[] = [
  { l: 22, t: 70, w: 10, h: 18, c: 'accent', r: -24 },
  { l: 60, t: 40, w: 8, h: 8, c: 'star', round: true },
  { l: 350, t: 52, w: 9, h: 16, c: 'sage-strong', r: 32 },
  { l: 318, t: 30, w: 10, h: 10, c: 'accent-dash', round: true },
  { l: 12, t: 150, w: 8, h: 14, c: 'star', r: 18 },
  { l: 368, t: 140, w: 8, h: 14, c: 'accent', r: -40 },
  { l: 196, t: 26, w: 7, h: 7, c: 'iris', round: true },
  { l: 120, t: 20, w: 9, h: 9, c: 'sage-strong', round: true },
];

/** A full-screen moment on paper, over the tab bar. */
function Moment({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.paper, overflow: 'hidden' }}>
        <ScrollView contentContainerStyle={{
          flexGrow: 1, gap: space(6), paddingTop: insets.top, paddingHorizontal: space(7), paddingBottom: insets.bottom + space(9),
        }}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * The match moment. × goes to the decided home: nothing forces cooking now.
 * The main action sends what isn't at home to the list.
 */
export function MatchView({ data, visible }: { data: DeckData; visible: boolean }) {
  const { t, tn, locale } = useI18n();
  const { c, shadow } = useTheme();
  const { userId, household, memberName, memberColor } = useSession();
  const router = useRouter();
  const recipeId = data.deck.matched_recipe_id!;
  const home = eveningPath(data.deck.for_date, todayIn(household!.timezone));
  const card = data.cards.find((x) => x.recipe_id === recipeId);
  const [sheet, setSheet] = useState(false);
  const [others, setOthers] = useState(false);
  // A little celebration when it lands.
  useEffect(() => {
    if (visible) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }, [visible, recipeId]);
  const { data: match, error: matchError } = useLive<{
    recipe: Recipe; ingredients: RecipeIngredient[]; portion: Portion | null; matches: string[]; missing: number; mutual: boolean; mealId: string | null;
  }>(`match:${data.deck.id}:${recipeId}`, async () => {
    const [r, ings, m, meal] = await Promise.all([
      card ? Promise.resolve({ data: card.recipe, error: null }) : supabase.from('recipes').select('*').eq('id', recipeId).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', recipeId).order('position'),
      supabase.rpc('deck_matches', { p_deck: data.deck.id }),
      supabase.from('meals').select('id').eq('deck_id', data.deck.id).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = must(ings) as RecipeIngredient[];
    const [proposals, portion] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients, deckTable(data.deck)),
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
  // Everyone's other yeses, best deck score first (deck_matches), from the deck's own cards.
  const otherMatches = (match?.matches ?? []).filter((id) => id !== recipeId)
    .map((id) => data.cards.find((x) => x.recipe_id === id)?.recipe)
    .filter((r): r is Recipe => !!r);
  const choose = async (id: string) => {
    setOthers(false);
    const { error } = await supabase.rpc('choose_match', { p_deck: data.deck.id, p_recipe: id });
    // meal_changed: that evening's dinner was replaced by hand since the match; it stays.
    if (error) toast(t(error.message.includes('meal_changed') ? 'match.mealChanged' : 'app.saveFailed'));
  };
  const insets = useSafeAreaInsets();
  const said = !match || match.mutual
    ? eaters.length === 1 ? t('match.youYes') : eaters.length === 2 ? t('match.bothYes') : t('match.allYes')
    : t('match.pickedTogether');
  const goHome = () => router.navigate(home);

  if (!recipe) return null;
  return (
    <Moment visible={visible} onClose={goHome}>
      {CONFETTI.map((x, k) => (
        <View key={k} pointerEvents="none" style={{
          position: 'absolute', left: `${(x.l / 390) * 100}%`, top: x.t, width: x.w, height: x.h, backgroundColor: c[x.c],
          transform: x.r ? [{ rotate: `${x.r}deg` }] : undefined, borderRadius: x.round ? x.w / 2 : 2,
        }} />
      ))}
      {/* Absolute ignores the scroll padding: clear the status bar and Dynamic Island ourselves. */}
      <View style={{ position: 'absolute', top: insets.top + space(2), right: space(5), zIndex: 1 }}>
        <IconButton name="x" filled label={t('app.close')} onPress={goHome} />
      </View>

      <View style={{ alignItems: 'center', gap: space(2), marginTop: space(10) + 50 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <AvatarPair people={eaters.map((id) => ({ id, name: memberName(id), color: memberColor(id) }))} />
          <T v="callout" color="muted">{said}</T>
        </View>
        <T v="title-l" center accessibilityRole="header">{t('match.decided')}</T>
      </View>

      <View style={{ transform: [{ rotate: '-1.5deg' }], borderRadius: radius.xl, backgroundColor: c.surface, boxShadow: shadow.card }}>
        <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: c.surface }}>
          <RecipePhoto recipe={recipe} emojiSize={64} style={{ height: 220 }} />
          <View style={{ gap: space(4), paddingTop: space(5), paddingHorizontal: space(6), paddingBottom: space(6) }}>
            <T v="title-s">{recipeTitle(recipe, locale)}</T>
            <RecipeFacts recipe={recipe} plate={portion} max={3} />
          </View>
        </View>
      </View>

      <View style={{ marginTop: 'auto', alignItems: 'center', gap: space(4) }}>
        {/* Shown with the rest, before the pantry check lands; most matches miss something.
            A tap before then opens the sheet once it has the ingredients. */}
        {match && match.missing === 0
          ? <T v="callout" color="sage-strong" center>{t('match.nothingMissing')}</T>
          : <Button block icon="basket" onPress={() => setSheet(true)}>{t('match.addIngredients')}</Button>}
        <Button block variant="secondary" onPress={() => router.push(`/recipes/${recipe.id}`)}>{t('match.viewRecipe')}</Button>
        {otherMatches.length > 0 && (
          <Button variant="text" onPress={() => setOthers(true)}>{tn('match.other', otherMatches.length)}</Button>
        )}
      </View>

      {/* Once the groceries are sorted, the evening is decided: back to Ce soir. */}
      <AddToListSheet open={sheet && !!match} onClose={() => setSheet(false)} onAdded={goHome} meals={listMeals} />

      <Sheet open={others} onClose={() => setOthers(false)} label={t('match.otherTitle')}>
        <SheetHeader title={t('match.otherTitle')} subtitle={t('match.otherSubtitle')} />
        <List>
          {otherMatches.map((r) => (
            <ListRow key={r.id} onPress={() => void choose(r.id)} icon={<RowThumb recipe={r} />} title={recipeTitle(r, locale)} />
          ))}
        </List>
      </Sheet>
    </Moment>
  );
}

/**
 * No veto, no tie-break: nobody agreed, so deal a new deck with the same
 * settings. The server leaves this deck's cards out and leans towards what
 * anyone liked in it.
 */
export function NoMatchView({ data, visible }: { data: DeckData; visible: boolean }) {
  const { t } = useI18n();
  const { household } = useSession();
  const router = useRouter();
  const save = useSave();
  const [dealing, setDealing] = useState(false);
  const { deck } = data;
  const home = eveningPath(deck.for_date, todayIn(household!.timezone));

  const deal = async () => {
    setDealing(true);
    try {
      const res = await callFunction<{ deck_id: string }>('deal-deck', {
        who_eating: deck.who_eating, extra_eaters: deck.extra_eaters ?? [], guests: deck.guests ?? 0, max_minutes: deck.max_minutes, mood: deck.mood, filters: deck.filters ?? {}, for_date: deck.for_date,
      }, 30_000);
      setDealing(false);
      router.setParams({ id: res.deck_id });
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
        <T v="title-m" center accessibilityRole="header">{t('noMatch.title')}</T>
        <T v="callout" color="muted" center style={{ maxWidth: 300 }}>{t('noMatch.subtitle')}</T>
      </View>
      <View style={{ marginTop: 'auto', alignItems: 'center', gap: space(4) }}>
        <Button block disabled={dealing} onPress={() => void deal()}>{dealing ? t('tonight.dealing') : t('noMatch.deal')}</Button>
        <Button variant="text" onPress={() => void skip()}>{t('noMatch.notTonight')}</Button>
      </View>
    </Moment>
  );
}
