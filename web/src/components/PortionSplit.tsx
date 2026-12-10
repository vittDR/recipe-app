// Who eats what: each plate's share of every part of the dish as served
// (the turkey in its sauce, the purée, the broccoli), with about how much it
// weighs; for a recipe without parts, its core lines (protein, starch,
// vegetables). Each plate has its kcal, protein, carbs, fat and fibre.
import { useI18n } from '../i18n/index.tsx';
import { EATER_COLOR, portionText } from '../lib/eaters.ts';
import { useCatalog } from '../lib/hooks.ts';
import { componentShares, coreLines, potQuantity, shareFraction, type TablePlate } from '../lib/portion.ts';
import { groupIngredients, ingredientName } from '../lib/products.ts';
import type { Recipe, RecipeIngredient } from '../lib/types.ts';
import { useAmount } from '../lib/units.ts';
import { Avatar, Sheet, SheetHeader } from './ui.tsx';

export function PortionSplit({ open, onClose, plates, recipe, ingredients }: {
  open: boolean;
  onClose: () => void;
  plates: TablePlate[];
  recipe: Pick<Recipe, 'servings' | 'components'>;
  /** The recipe's lines as written, for recipe.servings servings. */
  ingredients: RecipeIngredient[];
}) {
  const { t, tn, locale } = useI18n();
  const { linesAmount, number } = useAmount();
  const catalog = useCatalog();
  const recipeServings = recipe.servings;
  const shares = componentShares(recipe, ingredients, plates, catalog);
  const groups = shares ? [] : groupIngredients(coreLines(ingredients, recipeServings, catalog));
  const partName = (k: number) => {
    const names = recipe.components?.[k] ?? {};
    return names[locale] ?? names.en ?? Object.values(names)[0] ?? '';
  };
  // Grams once cooked, rounded to 5 g: an estimate, not a weighing.
  const grams = (g: number) => t('recipe.aboutGrams', { n: number(Math.max(5, Math.round(g / 5) * 5)) });

  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.splitTitle')}>
      <SheetHeader title={t('recipe.splitTitle')} subtitle={t(shares ? 'recipe.splitPartsSubtitle' : 'recipe.splitSubtitle')} />
      <div className="stack stack--blocks">
        {plates.map((p) => {
          // The guests' plate has no name of its own.
          const name = p.guests ? t('recipe.splitGuests') : p.name;
          return (
            <section key={p.id} className="portion-split">
              <header className="portion-split__head">
                <Avatar name={name} color={p.color ?? EATER_COLOR} />
                <span className="portion-split__who">
                  <span className="card__title d-block">{name}</span>
                  <span className="t-label muted d-block">
                    {[
                      // A member's plate is sized part by part, so a count of servings would mislead.
                      !p.member && tn('recipe.servings', p.servings, { count: portionText(p.servings) }),
                      t('recipe.kcal', { n: Math.round(p.kcal) }),
                      t('recipe.protein', { n: Math.round(p.protein_g) }),
                      p.carbs_g != null && t('recipe.carbs', { n: Math.round(p.carbs_g) }),
                      p.fat_g != null && t('recipe.fat', { n: Math.round(p.fat_g) }),
                      p.fibre_g != null && t('recipe.fibre', { n: Math.round(p.fibre_g) }),
                    ].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </header>
              {shares && (
                <div className="list ingredient-list">
                  {shares.get(p.id)!.map((part) => (
                    <div key={part.index} className="ingredient-row">
                      <span className="ingredient-row__name">{partName(part.index)}</span>
                      <span className="portion-split__share">{shareFraction(part.share)}</span>
                      <span className="portion-split__grams muted">{part.grams ? grams(part.grams) : ''}</span>
                    </div>
                  ))}
                </div>
              )}
              {groups.length > 0 && (
                <div className="list ingredient-list">
                  {groups.map((g) => {
                    const plate = { factors: p.factors, servings: p.servings };
                    const lines = g.map((l) => ({ ...l, quantity: potQuantity(l, recipeServings, plate, catalog) }));
                    return (
                      <div key={g[0].id} className="ingredient-row">
                        <span className="ingredient-row__qty">{linesAmount(lines, catalog?.find(g[0].name))}</span>
                        <span className="ingredient-row__name">{ingredientName(g[0], locale)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
