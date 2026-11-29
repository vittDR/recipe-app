// Who eats what: the pot's core lines (protein, starch, vegetables) split
// between the plates at the table, each with its kcal and protein.
import { useI18n } from '../i18n/index.tsx';
import { EATER_COLOR, portionText } from '../lib/eaters.ts';
import { useCatalog } from '../lib/hooks.ts';
import { coreLines, potQuantity, type TablePlate } from '../lib/portion.ts';
import { groupIngredients, ingredientName } from '../lib/products.ts';
import type { RecipeIngredient } from '../lib/types.ts';
import { useAmount } from '../lib/units.ts';
import { Avatar, Sheet, SheetHeader } from './ui.tsx';

export function PortionSplit({ open, onClose, plates, ingredients, recipeServings }: {
  open: boolean;
  onClose: () => void;
  plates: TablePlate[];
  /** The recipe's lines as written, for recipeServings servings. */
  ingredients: RecipeIngredient[];
  recipeServings: number;
}) {
  const { t, tn, locale } = useI18n();
  const { linesAmount } = useAmount();
  const catalog = useCatalog();
  const groups = groupIngredients(coreLines(ingredients, recipeServings, catalog));

  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.splitTitle')}>
      <SheetHeader title={t('recipe.splitTitle')} subtitle={t('recipe.splitSubtitle')} />
      <div className="stack stack--blocks">
        {plates.map((p) => (
          <section key={p.id} className="portion-split">
            <header className="portion-split__head">
              <Avatar name={p.name} color={p.color ?? EATER_COLOR} />
              <span className="portion-split__who">
                <span className="card__title d-block">{p.name}</span>
                <span className="t-label muted d-block">
                  {[
                    // A member's plate is sized part by part, so a count of servings would mislead.
                    !p.member && tn('recipe.servings', p.servings, { count: portionText(p.servings) }),
                    t('recipe.kcal', { n: Math.round(p.kcal) }),
                    t('recipe.protein', { n: Math.round(p.protein_g) }),
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
            </header>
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
        ))}
      </div>
    </Sheet>
  );
}
