// A recipe, the same wherever it opens, as on the web
// (web/src/components/RecipeView.tsx): from the Recipes tab (the recipe
// route) or from a card in a deck (the expanded card in Swipe, the taste
// quiz). Photo with its buttons (back or close on the left; the macros chart
// and the heart on the right; the deck's badge at the bottom), then the body:
// stats, portions and who eats what, cookware, ingredients for everyone at the
// table, steps. Macros, tags and source are in the chart's sheet. What happens
// at the bottom (cook and plan, or swipe) is the caller's.
//
// Native: RecipeView is its own vertical ScrollView filling its parent
// (flex: 1). `leading` is placed top left over the photo and `badge` bottom
// left; `bottomInset` leaves room under the content for the caller's pinned
// action, which `bottom` draws over the scroll.
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { classifyRow, plateParts } from '@logic/classify.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { todayIn, useCatalog, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { visibleTags } from '@web/lib/classes.ts';
import { fetchPortion, fetchTablePlates, macrosOf, myPlate, scaleLines, type Portion, type TablePlate } from '@web/lib/portion.ts';
import { INGREDIENT_SELECT } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { HouseholdRecipe, Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { AddToListSheet, loadProposals } from '@/features/groceries/AddToListSheet.tsx';
import { Icon, IconButton, Press, RecipePhoto, Spinner, T } from '@/components/ui.tsx';
import { radius, space, touch, useTheme } from '@/theme/index.tsx';
import { AboutSheet } from './AboutSheet.tsx';
import { PortionSplit } from './PortionSplit.tsx';
import { HeartButton, HOUSEHOLD_RECIPE, saveFavorite } from './Rating.tsx';
import { RecipeBody } from './RecipeBody.tsx';

/** Who's at the table: a deck's eaters. Left out, everyone in the household. */
export interface Table {
  eaters: string[];
  extra?: string[] | null;
  /** Guests at the table: a plain portion each. */
  guests?: number | null;
}

interface RecipeData {
  recipe: Recipe;
  ingredients: RecipeIngredient[];
  portion: Portion | null;
  /** Everyone's plate at the table, you first. */
  plates: TablePlate[] | null;
  /** Ingredient ids probably at home. */
  atHome: Set<string>;
  cooked: number;
  /** The household's rating and heart. */
  mark: HouseholdRecipe | null;
}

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
  table?: Table;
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
  const { household, goals, members, userId } = useSession();
  const save = useSave();
  const [listOpen, setListOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const today = todayIn(household!.timezone);
  const tableKey = table ? `:${[...table.eaters].sort().join(',')}+${[...(table.extra ?? [])].sort().join(',')}+${table.guests ?? 0}` : '';
  const { data, reload, set } = useLive<RecipeData>(`recipe:${id}${tableKey}`, async () => {
    const [r, ings, cooked, mark] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', id).order('position'),
      // Cooked, or planned for an evening that's past: eaten all the same.
      supabase.from('meals').select('id', { count: 'exact', head: true })
        .eq('household_id', household!.id).eq('recipe_id', id).neq('status', 'skipped')
        .or(`status.eq.cooked,for_date.lt.${today}`),
      supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', household!.id).eq('recipe_id', id).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = must(ings) as RecipeIngredient[];
    // Everyone at the table, each plate scaled part by part.
    const at = table && { eaters: table.eaters, extra: table.extra ?? [], guests: table.guests ?? 0 };
    const [proposals, portion, plates] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients, at),
      fetchTablePlates(recipe, ingredients, members, userId!, household!.id, at).catch(() => null),
    ]);
    return {
      recipe,
      ingredients,
      portion,
      plates,
      atHome: new Set(proposals.filter((x) => !x.add).map((x) => x.ingredient.id)),
      cooked: cooked.count ?? 0,
      mark: (mark.data as HouseholdRecipe | null) ?? null,
    };
  }, [{ table: 'household_recipes', filter: `household_id=eq.${household!.id}` }]);
  const listMeals = useMemo(() => (data
    ? [{ recipe: data.recipe, ingredients: data.ingredients, potServings: data.portion?.pot_servings, potFactors: data.portion?.pot_factors }]
    : []), [data]);

  const photoHeight = PHOTO_HEIGHT + insets.top;
  const top = insets.top + space(5);
  const photo = (shown: Pick<Recipe, 'title' | 'tags' | 'image_path'> | undefined, right?: ReactNode) => (
    <View style={{ height: photoHeight }}>
      {shown
        ? <RecipePhoto recipe={shown} emojiSize={80} style={{ flex: 1 }} />
        : <View style={{ flex: 1, backgroundColor: c['accent-soft'] }} />}
      <View style={{ position: 'absolute', top, left: space(5) }}>{leading}</View>
      {right && <View style={{ position: 'absolute', top, right: space(5), flexDirection: 'row', gap: space(3) }}>{right}</View>}
      {badge != null && <View style={{ position: 'absolute', bottom: OVERLAP + space(4), left: space(5) }}>{badge}</View>}
    </View>
  );
  const sheetStyle = {
    marginTop: -OVERLAP, paddingTop: space(7), paddingHorizontal: space(7),
    borderTopLeftRadius: radius['2xl'], borderTopRightRadius: radius['2xl'], backgroundColor: c.paper,
  } as const;

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: c.paper }}>
        {photo(preview)}
        <View style={sheetStyle}><Spinner /></View>
        {bottom?.(null)}
      </View>
    );
  }
  const { recipe, ingredients, portion } = data;
  // What goes in the pot: everyone at the table, each plate scaled part by part.
  const pot = portion && { factors: portion.pot_factors, servings: portion.pot_servings };
  const potLines = scaleLines(ingredients, recipe.servings, pot, catalog);

  // Carbs, fat and fibre per serving, part by part, from the ingredients.
  const parts = catalog
    ? plateParts(ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name) })), recipe.servings)
    : null;
  const fallback = portion ? null : myPlate(recipe, goals);
  const plateServings = portion?.servings ?? (fallback && recipe.kcal_per_serving ? fallback.kcal / recipe.kcal_per_serving : 1);
  const plateMacros = macrosOf(recipe, parts, portion?.factors ?? null, plateServings, portion ?? fallback);
  const servingMacros = macrosOf(recipe, parts, null, 1);

  const favorite = !!data.mark?.favorite;
  const toggleFavorite = async (on: boolean) => {
    set((d) => d && { ...d, mark: { recipe_id: recipe.id, stars: null, rated_by: null, rated_at: null, ...d.mark, favorite: on } });
    const done = on ? t('rating.addedFavorite') : t('rating.removedFavorite');
    if (!(await save(saveFavorite(household!.id, recipe.id, on), done))) void reload();
  };
  // "Cooked 3 times · ★ 4", from the household's meals and rating.
  const overline = [data.cooked > 0 && tn('recipe.cookedTimes', data.cooked), data.mark?.stars && `★ ${data.mark.stars}`]
    .filter(Boolean).join(' · ');
  // Worked out from the ingredients, steps and tags, like for every recipe (logic/classify.ts).
  const about = catalog
    ? visibleTags(classifyRow({ ...recipe, recipe_ingredients: ingredients }, catalog), dietClassOf(ingredients.map((i) => catalog.find(i.name))), t)
    : [];
  const sourceUrl = recipe.source_url;

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomInset + insets.bottom + space(7) }}>
        {photo(recipe, (
          <>
            <IconButton name="chart" filled strokeWidth={2.6} label={t('macros.open')} onPress={() => setAboutOpen(true)} />
            <HeartButton glass on={favorite} onChange={(on) => void toggleFavorite(on)} />
          </>
        ))}
        <View style={sheetStyle}>
          <RecipeBody recipe={recipe} ingredients={potLines} portions={portion?.pot_servings ?? recipe.servings}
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
      </ScrollView>

      {data.plates && (
        <PortionSplit open={splitOpen} onClose={() => setSplitOpen(false)} plates={data.plates}
          recipe={recipe} ingredients={ingredients} />
      )}
      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} title={recipeTitle(recipe, locale)}
        plate={plateMacros} serving={servingMacros} goals={goals} estimated={recipe.macros_estimated}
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
