// A recipe, the same wherever it opens: from the Recipes tab (the recipe
// route) or from a card in a deck (the expanded card in Swipe, the taste
// quiz). Photo with its buttons (back or close on the left; the macros chart
// and the heart on the right; the deck's badge at the bottom), then the body:
// info grid (time, difficulty, pans and pots, energy, protein, price per
// portion), portions and the split, ingredients for everyone at the table, steps. Macros, tags and source are in the chart's sheet. What happens
// at the bottom (cook and plan, or swipe) is the caller's.
//
// Native: RecipeView is its own vertical ScrollView filling its parent
// (flex: 1). `leading` is placed top left over the photo and `badge` bottom
// left; `bottomInset` leaves room under the content for the caller's pinned
// action, which `bottom` draws over the scroll.
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { classifyRow, plateParts } from '@logic/classify.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { useCatalog, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { visibleTags } from '@shared/lib/classes.ts';
import { potCost, usePrices } from '@shared/lib/prices.ts';
import { myPlate, plateMacros, potOf, scaleLines } from '@shared/lib/portion.ts';
import { useRecipeData } from '@shared/lib/recipeView.ts';
import type { TableAt } from '@shared/lib/portion.ts';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import { webUrl } from '@shared/lib/text.ts';
import type { Recipe } from '@shared/lib/types.ts';
import { AddToListSheet } from '@/features/groceries/AddToListSheet.tsx';
import { Icon, IconButton, Press, RecipePhoto, Spinner, T } from '@/components/ui.tsx';
import { radius, space, touch, useTheme } from '@/theme/index.tsx';
import { AboutSheet } from './AboutSheet.tsx';
import { PortionSplit } from './PortionSplit.tsx';
import { HeartButton, saveFavorite } from './Rating.tsx';
import { RecipeBody } from './RecipeBody.tsx';



const PHOTO_HEIGHT = 300;
/** How far the content sheet rides up over the photo. */
const OVERLAP = 28;

/** "marmiton.org" from a source link (no URL parsing: Hermes' URL is partial). */
export function hostOf(url: string): string {
  return url.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./, '');
}

export function RecipeView({ id, preview, table, leading, badge, children, bottom, bottomInset = 0 }: {
  id: string;
  /** The recipe as already known (a deck card), for the photo while the rest loads. */
  preview?: Pick<Recipe, 'title' | 'tags' | 'image_path'>;
  table?: TableAt;
  /** Top left of the photo: back, or close. */
  leading: ReactNode;
  /** On the photo, bottom left: the deck's reason for the card. */
  badge?: ReactNode;
  /** After the steps, given the recipe: e.g. Remove recipe. */
  children?: (recipe: Recipe) => ReactNode;
  /** The pinned bar at the bottom, given the recipe once loaded: e.g. Cook and Plan for a day. */
  bottom?: (recipe: Recipe | null) => ReactNode;
  /** Native: room under the content for the caller's pinned action (points). */
  bottomInset?: number;
}) {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const catalog = useCatalog();
  const { household, goals } = useSession();
  const save = useSave();
  const [listOpen, setListOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const { data, reload, set, listMeals } = useRecipeData(id, table);
  const prices = usePrices();

  const photoHeight = PHOTO_HEIGHT + insets.top;
  const top = insets.top + space(5);
  // Pulled down past the top (iOS bounce): the photo grows to fill the gap
  // instead of leaving bare paper above it, and the buttons stay put.
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { scrollY.value = e.contentOffset.y; });
  const photo = (shown: Pick<Recipe, 'title' | 'tags' | 'image_path'> | undefined, right?: ReactNode) => (
    <View style={{ height: photoHeight }}>
      <Stretch y={scrollY} height={photoHeight}>
        {shown
          ? <RecipePhoto recipe={shown} emojiSize={80} style={{ flex: 1 }} />
          : <View style={{ flex: 1, backgroundColor: c['accent-soft'] }} />}
      </Stretch>
      <Pinned y={scrollY} style={{ position: 'absolute', top, left: space(5) }}>{leading}</Pinned>
      {right && <Pinned y={scrollY} style={{ position: 'absolute', top, right: space(5), flexDirection: 'row', gap: space(3) }}>{right}</Pinned>}
      {badge != null && <View style={{ position: 'absolute', bottom: OVERLAP + space(4), left: space(5) }}>{badge}</View>}
    </View>
  );
  const sheetStyle = {
    marginTop: -OVERLAP, paddingTop: space(7), paddingHorizontal: space(7),
    borderTopLeftRadius: radius['2xl'], borderTopRightRadius: radius['2xl'], backgroundColor: c.paper,
  } as const;

  // The pot, the plates' macros and the tags: worked out once per load, not on every sheet opened.
  const worked = useMemo(() => {
    if (!data) return null;
    const { recipe, ingredients, portion } = data;
    // What goes in the pot: everyone at the table, each plate scaled part by part.
    const potLines = scaleLines(ingredients, recipe.servings, potOf(portion), catalog);
    // Carbs, fat and fibre per serving, part by part, from the ingredients.
    const parts = catalog
      ? plateParts(ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name) })), recipe.servings)
      : null;
    const fallback = portion ? null : myPlate(recipe, goals);
    const plateServings = portion?.servings ?? (fallback && recipe.kcal_per_serving ? fallback.kcal / recipe.kcal_per_serving : 1);
    // Worked out from the ingredients, steps and tags, like for every recipe (logic/classify.ts).
    const classified = catalog
      ? { c: classifyRow({ ...recipe, recipe_ingredients: ingredients }, catalog), diet: dietClassOf(ingredients.map((i) => catalog.find(i.name))) }
      : null;
    return {
      potLines,
      myMacros: plateMacros(recipe, parts, portion?.factors ?? null, plateServings, portion ?? fallback),
      servingMacros: plateMacros(recipe, parts, null, 1),
      classified,
    };
  }, [data, catalog, goals]);

  if (!data || !worked) {
    return (
      <View style={{ flex: 1, backgroundColor: c.paper }}>
        {photo(preview)}
        <View style={sheetStyle}><Spinner /></View>
        {bottom?.(null)}
      </View>
    );
  }
  const { recipe, ingredients, portion } = data;
  const { potLines, myMacros, servingMacros, classified } = worked;
  // What the pot costs per serving, only when every ingredient that counts has a price (shared/lib/prices.ts).
  const portions = portion?.pot_servings ?? recipe.servings;
  const cost = prices && catalog && portions ? potCost(potLines, portions, catalog, prices) : null;

  const favorite = !!data.mark?.favorite;
  const toggleFavorite = async (on: boolean) => {
    set((d) => d && { ...d, mark: { recipe_id: recipe.id, stars: null, rated_by: null, rated_at: null, ...d.mark, favorite: on } });
    const done = on ? t('rating.addedFavorite') : t('rating.removedFavorite');
    if (!(await save(saveFavorite(household!.id, recipe.id, on), done))) void reload();
  };
  // "Cooked 3 times · ★ 4", from the household's meals and rating.
  const overline = [data.cooked > 0 && tn('recipe.cookedTimes', data.cooked), data.mark?.stars && `★ ${data.mark.stars}`]
    .filter(Boolean).join(' · ');
  const about = classified ? visibleTags(classified.c, classified.diet, t) : [];
  // Only a web address opens: the row is shared household data.
  const sourceUrl = webUrl(recipe.source_url);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: bottomInset + insets.bottom + space(7) }}>
        {photo(recipe, (
          <>
            <IconButton name="chart" filled strokeWidth={2.6} label={t('macros.open')} onPress={() => setAboutOpen(true)} />
            <HeartButton glass on={favorite} onChange={(on) => void toggleFavorite(on)} />
          </>
        ))}
        <View style={sheetStyle}>
          <RecipeBody recipe={recipe} ingredients={potLines} portions={portions}
            cost={cost && prices ? t('prices.total', { range: prices.format(cost.perServing) }) : null}
            onPortions={data.plates && data.plates.length > 1 ? () => setSplitOpen(true) : undefined} atHome={data.atHome}
            plate={portion && { kcal: portion.kcal, protein_g: portion.protein_g }}
            overline={overline || undefined}
            ingredientsAction={(
              // Green, like the groceries.
              <Press accessibilityRole="button" onPress={() => setListOpen(true)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: touch, paddingHorizontal: space(1) }}>
                <Icon name="basket" size={18} strokeWidth={2.5} color={c['sage-strong']} />
                <T v="callout" weight="600" color="sage-strong" style={{ fontSize: 15 }}>{t('recipe.addToGroceries')}</T>
              </Press>
            )}>
            {children?.(recipe)}
          </RecipeBody>
        </View>
      </Animated.ScrollView>

      {data.plates && (
        <PortionSplit open={splitOpen} onClose={() => setSplitOpen(false)} plates={data.plates}
          recipe={recipe} ingredients={ingredients} />
      )}
      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} title={recipeTitle(recipe, locale)}
        plate={myMacros} serving={servingMacros} goals={goals} estimated={recipe.macros_estimated}
        tags={[
          ...about,
          ...(recipe.collection === 'original' || recipe.collection === 'web' ? [t(`collection.${recipe.collection}One`)] : []),
        ]}
        source={sourceUrl && (
          <Press accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(sourceUrl).catch(() => undefined)}>
            <T v="callout" color="accent-text" weight="600" style={{ textDecorationLine: 'underline' }}>{recipe.source_name ?? hostOf(sourceUrl)}</T>
          </Press>
        )} />
      <AddToListSheet open={listOpen} onClose={() => { setListOpen(false); void reload(); }} meals={listMeals} />
      {bottom?.(recipe)}
    </View>
  );
}

/** The photo, scaled up from its bottom edge by however far the page is pulled down past the top. */
function Stretch({ y, height, children }: { y: SharedValue<number>; height: number; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const pull = Math.max(0, -y.value);
    // Scaling about the centre grows it pull/2 each way: shift up by pull/2 so
    // its top meets the screen's top and its bottom stays under the sheet.
    return { transform: [{ translateY: -pull / 2 }, { scale: interpolate(pull, [0, height], [1, 2]) }] };
  });
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

/** Buttons over the photo: held at the top of the screen while it stretches. */
function Pinned({ y, style, children }: { y: SharedValue<number>; style: object; children: ReactNode }) {
  const pinned = useAnimatedStyle(() => ({ transform: [{ translateY: Math.min(0, y.value) }] }));
  return <Animated.View style={[style, pinned]}>{children}</Animated.View>;
}
