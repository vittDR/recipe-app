// A recipe, the same wherever it opens: from the Recipes tab (RecipeScreen) or
// from a card in a deck (the expanded card in Swipe). Photo with its buttons
// (back or close on the left; the macros chart and the heart on the right; the
// deck's badge at the bottom), then the body: stats, portions and who eats what,
// cookware, ingredients for everyone at the table, steps. Macros, tags and
// source are in the chart's sheet. What happens at the bottom (cook, or swipe) is the caller's.
import { useState, type ReactNode } from 'react';
import { classifyRow, plateParts } from '@logic/classify.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { useI18n } from '../i18n/index.tsx';
import { visibleTags } from '../lib/classes.ts';
import { useCatalog, useSave } from '../lib/hooks.ts';
import { myPlate, plateMacros, scaleLines } from '../lib/portion.ts';
import { type Table, useRecipeData } from '../lib/recipeView.ts';
import { recipeTitle } from '../lib/recipeText.ts';
import { useSession } from '../lib/session.tsx';
import type { Recipe } from '../lib/types.ts';
import { AboutSheet } from './AboutSheet.tsx';
import { AddToListSheet } from './AddToListSheet.tsx';
import { Icon } from './Icon.tsx';
import { PortionSplit } from './PortionSplit.tsx';
import { HeartButton, saveFavorite } from './Rating.tsx';
import { RecipeBody } from './RecipeBody.tsx';
import { Button, Spinner, imageStyle, recipeEmoji } from './ui.tsx';

export type { Table } from '../lib/recipeView.ts';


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
  const { household, goals } = useSession();
  const save = useSave();
  const [listOpen, setListOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const { data, reload, set, listMeals } = useRecipeData(id, table);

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
  const myMacros = plateMacros(recipe, parts, portion?.factors ?? null, plateServings, portion ?? fallback);
  const servingMacros = plateMacros(recipe, parts, null, 1);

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
        plate={myMacros} serving={servingMacros} goals={goals} estimated={recipe.macros_estimated}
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
