import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Icon } from '../../components/Icon.tsx';
import { Button, ModeBar, ProgressBar, Spinner } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { recipeTitle, recipeSteps } from '../../lib/recipeText.ts';
import { useCatalog, useLive, useWakeLock } from '../../lib/hooks.ts';
import { groupIngredients, INGREDIENT_SELECT, ingredientName } from '../../lib/products.ts';
import { fetchPortion, scaleLines, type Portion } from '../../lib/portion.ts';
import { must, supabase } from '../../lib/supabase.ts';
import type { Recipe, RecipeIngredient } from '../../lib/types.ts';
import { useAmount } from '../../lib/units.ts';

/** Step-by-step, large type, screen kept awake. Step 0 lists ingredients. */
export function CookingScreen() {
  const { id } = useParams();
  const { t, locale } = useI18n();
  const { linesAmount, stepsText } = useAmount();
  const catalog = useCatalog();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  useWakeLock(true);
  const { data } = useLive<{ recipe: Recipe; ingredients: RecipeIngredient[]; portion: Portion | null }>(`cooking:${id}`, async () => {
    const [r, i] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id!).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', id!).order('position'),
    ]);
    const recipe = must(r) as Recipe;
    const lines = must(i) as RecipeIngredient[];
    return { recipe, ingredients: lines, portion: await fetchPortion(recipe, lines) };
  });

  if (!data) return <Spinner />;
  const { recipe, portion } = data;
  // What goes in the pot: everyone at the table, as on the recipe page.
  const ingredients = scaleLines(data.ingredients, recipe.servings, portion && { factors: portion.pot_factors, servings: portion.pot_servings }, catalog);
  // Temperatures, volumes and lengths in the household's measures ("[[200 °C]]" → 400 °F in the US).
  const steps = stepsText(recipeSteps(recipe, locale), ingredients);
  const total = steps.length;

  return (
    <main className="screen screen--plain">
      <ModeBar title={step === 0 ? t('recipe.ingredients') : t('recipe.step', { n: step, total })} onClose={() => navigate(-1)} />
      <ProgressBar value={step} max={Math.max(total, 1)} />
      <h1 className="t-title-s muted m-0 mt-4">{recipeTitle(recipe, locale)}</h1>
      <div className="cooking__body">
        {step === 0 ? (
          <ul className="stack cooking__ingredients">
            {groupIngredients(ingredients).map((lines) => (
              <li key={lines[0].id} className="row row--between"><span>{ingredientName(lines[0], locale)}</span><span className="muted">{linesAmount(lines, catalog?.find(lines[0].name))}</span></li>
            ))}
          </ul>
        ) : (
          <p className="cooking__step" aria-live="polite">{steps[step - 1]}</p>
        )}
      </div>
      <div className="row">
        <Button variant="secondary" disabled={step === 0} onClick={() => setStep((s) => s - 1)} aria-label={t('app.back')}>
          <Icon name="back" />
        </Button>
        <Button block onClick={() => (step >= total ? navigate(-1) : setStep((s) => s + 1))}>
          {step >= total ? t('app.done') : t('app.next')}
        </Button>
      </div>
    </main>
  );
}
