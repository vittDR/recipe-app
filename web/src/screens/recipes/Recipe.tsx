import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { classifyRow, plateParts } from '@logic/classify.ts';
import { AddToListSheet, loadProposals } from '../../components/AddToListSheet.tsx';
import { Icon } from '../../components/Icon.tsx';
import { AboutSheet } from '../../components/AboutSheet.tsx';
import { HeartButton, HOUSEHOLD_RECIPE, saveFavorite } from '../../components/Rating.tsx';
import { PortionSplit } from '../../components/PortionSplit.tsx';
import { RecipeBody } from '../../components/RecipeBody.tsx';
import { Button, confirmSheet, Screen, Spinner, imageStyle, recipeEmoji } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { recipeTitle } from '../../lib/recipeText.ts';
import { visibleTags } from '../../lib/classes.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { todayIn, useCatalog, useLive, useSave } from '../../lib/hooks.ts';
import { INGREDIENT_SELECT } from '../../lib/products.ts';
import { fetchPortion, fetchTablePlates, macrosOf, myPlate, scaleLines, type Portion, type TablePlate } from '../../lib/portion.ts';
import { useSession } from '../../lib/session.tsx';
import { must, supabase } from '../../lib/supabase.ts';
import type { HouseholdRecipe, Recipe, RecipeIngredient } from '../../lib/types.ts';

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

/** One vertical scroll: photo, facts, cookware, ingredients, steps; cooking at the bottom. Macros, tags and source in the "i" sheet. */
export function RecipeScreen() {
  const { id } = useParams();
  const { t, tn, locale } = useI18n();
  const catalog = useCatalog();
  const { household, goals, members, userId } = useSession();
  const navigate = useNavigate();
  const save = useSave();
  const [sheet, setSheet] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const today = todayIn(household!.timezone);
  const { data, reload, set } = useLive<RecipeData>(`recipe:${id}`, async () => {
    const [r, ings, cooked, mark] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id!).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', id!).order('position'),
      // Cooked, or planned for an evening that's past: eaten all the same.
      supabase.from('meals').select('id', { count: 'exact', head: true })
        .eq('household_id', household!.id).eq('recipe_id', id!).neq('status', 'skipped')
        .or(`status.eq.cooked,for_date.lt.${today}`),
      supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', household!.id).eq('recipe_id', id!).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = must(ings) as RecipeIngredient[];
    // Everyone in the household at the table, each plate scaled part by part.
    const [proposals, portion, plates] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients),
      fetchTablePlates(recipe, ingredients, members, userId!, household!.id).catch(() => null),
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

  if (!data) return <Screen back><Spinner /></Screen>;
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

  const own = recipe.household_id === household!.id;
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
  const remove = async () => {
    if (!(await confirmSheet(t('recipe.removeConfirm'), { confirmLabel: t('app.delete') }))) return;
    if (await save(supabase.from('recipes').delete().eq('id', recipe.id))) navigate('/recipes', { replace: true });
  };

  return (
    <main className="recipe-page">
      <div className="recipe-photo" style={imageStyle(recipe.image_path)}>
        {!imageStyle(recipe.image_path) && <span aria-hidden>{recipeEmoji(recipe.title, recipe.tags)}</span>}
        <button type="button" className="icon-btn icon-btn--glass recipe-photo__left" aria-label={t('app.back')} onClick={() => navigate(-1)}>
          <Icon name="back" />
        </button>
        <span className="recipe-photo__right">
          <button type="button" className="icon-btn icon-btn--glass" aria-label={t('macros.open')} onClick={() => setAboutOpen(true)}>
            <Icon name="info" />
          </button>
          <HeartButton glass on={favorite} onChange={(on) => void toggleFavorite(on)} />
        </span>
      </div>
      <div className="recipe-sheet">
        <RecipeBody recipe={recipe} ingredients={potLines} portions={portion?.pot_servings ?? recipe.servings}
          onPortions={data.plates && data.plates.length > 1 ? () => setSplitOpen(true) : undefined} atHome={data.atHome}
          plate={portion && { kcal: portion.kcal, protein_g: portion.protein_g }}
          overline={overline || undefined}
          onMacros={() => setAboutOpen(true)}
          ingredientsAction={(
            <Button small variant="text" onClick={() => setSheet(true)}><Icon name="basket" size={18} /> {t('tonight.groceries')}</Button>
          )}>
          {own && (
            <div className="recipe-page__more">
              <Button variant="danger" onClick={() => void remove()}>{t('recipe.remove')}</Button>
            </div>
          )}
        </RecipeBody>
      </div>

      <div className="bottom-action">
        <Button block onClick={() => navigate(`/recipes/${recipe.id}/cook`)}><Icon name="pot" /> {t('tonight.startCooking')}</Button>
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
      <AddToListSheet open={sheet} onClose={() => { setSheet(false); void reload(); }} meals={listMeals} />
    </main>
  );
}
