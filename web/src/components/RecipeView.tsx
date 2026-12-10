// A recipe, the same wherever it opens: from the Recipes tab (RecipeScreen) or
// from a card in a deck (the expanded card in Swipe). Photo with its buttons
// (back or close on the left; the macros chart and the heart on the right; the
// deck's badge at the bottom), then the body: stats, portions and who eats what,
// cookware, ingredients for everyone at the table, steps. Macros, tags and
// source are in the chart's sheet. What happens at the bottom (cook, or swipe) is the caller's.
import { useMemo, useState, type ReactNode } from 'react';
import { classifyRow, plateParts } from '@logic/classify.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { useI18n } from '../i18n/index.tsx';
import { visibleTags } from '../lib/classes.ts';
import { todayIn, useCatalog, useLive, useSave } from '../lib/hooks.ts';
import { fetchPortion, fetchTablePlates, macrosOf, myPlate, scaleLines, type Portion, type TablePlate } from '../lib/portion.ts';
import { INGREDIENT_SELECT } from '../lib/products.ts';
import { recipeTitle } from '../lib/recipeText.ts';
import { useSession } from '../lib/session.tsx';
import { must, supabase } from '../lib/supabase.ts';
import type { HouseholdRecipe, Recipe, RecipeIngredient } from '../lib/types.ts';
import { AboutSheet } from './AboutSheet.tsx';
import { AddToListSheet, loadProposals } from './AddToListSheet.tsx';
import { Icon } from './Icon.tsx';
import { PortionSplit } from './PortionSplit.tsx';
import { HeartButton, HOUSEHOLD_RECIPE, saveFavorite } from './Rating.tsx';
import { RecipeBody } from './RecipeBody.tsx';
import { Button, Spinner, imageStyle, recipeEmoji } from './ui.tsx';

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

export function RecipeView({ id, preview, table, leading, badge, children, bottom }: {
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
}) {
  const { t, tn, locale } = useI18n();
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

  if (!data) {
    return (
      <>
        <div className="recipe-photo" style={preview && imageStyle(preview.image_path)}>
          {preview && !imageStyle(preview.image_path) && <span aria-hidden>{recipeEmoji(preview.title, preview.tags)}</span>}
          {leading}
          {badge}
        </div>
        <div className="recipe-sheet"><Spinner /></div>
        {bottom?.(null)}
      </>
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

  return (
    <>
      <div className="recipe-photo" style={imageStyle(recipe.image_path)}>
        {!imageStyle(recipe.image_path) && <span aria-hidden>{recipeEmoji(recipe.title, recipe.tags)}</span>}
        {leading}
        <span className="recipe-photo__right">
          <button type="button" className="icon-btn icon-btn--glass" aria-label={t('macros.open')} onClick={() => setAboutOpen(true)}>
            <Icon name="chart" strokeWidth={2.6} />
          </button>
          <HeartButton glass on={favorite} onChange={(on) => void toggleFavorite(on)} />
        </span>
        {badge}
      </div>
      <div className="recipe-sheet">
        <RecipeBody recipe={recipe} ingredients={potLines} portions={portion?.pot_servings ?? recipe.servings}
          onPortions={data.plates && data.plates.length > 1 ? () => setSplitOpen(true) : undefined} atHome={data.atHome}
          plate={portion && { kcal: portion.kcal, protein_g: portion.protein_g }}
          overline={overline || undefined}
          ingredientsAction={(
            <Button small variant="text" className="recipe-groceries" onClick={() => setListOpen(true)}>
              <Icon name="basket" size={18} strokeWidth={2.5} /> {t('recipe.addToGroceries')}
            </Button>
          )}>
          {children?.(recipe)}
        </RecipeBody>
      </div>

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
        source={recipe.source_url && (
          <a href={recipe.source_url} target="_blank" rel="noreferrer">{recipe.source_name ?? new URL(recipe.source_url).hostname}</a>
        )} />
      <AddToListSheet open={listOpen} onClose={() => { setListOpen(false); void reload(); }} meals={listMeals} />
      {bottom?.(recipe)}
    </>
  );
}
