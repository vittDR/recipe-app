import { useNavigate, useParams } from 'react-router';
import { Icon } from '../../components/Icon.tsx';
import { RecipeView } from '../../components/RecipeView.tsx';
import { Button, confirmSheet } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSave } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { supabase } from '../../lib/supabase.ts';
import type { Recipe } from '../../lib/types.ts';

/** A recipe from the Recipes tab (RecipeView, as in a deck); cooking at the bottom. */
export function RecipeScreen() {
  const { id } = useParams();
  const { t } = useI18n();
  const { household } = useSession();
  const navigate = useNavigate();
  const save = useSave();

  const remove = async (recipe: Recipe) => {
    if (!(await confirmSheet(t('recipe.removeConfirm'), { confirmLabel: t('app.delete') }))) return;
    if (await save(supabase.from('recipes').delete().eq('id', recipe.id))) navigate('/recipes', { replace: true });
  };

  return (
    <main className="recipe-page">
      <RecipeView id={id!}
        leading={(
          <button type="button" className="icon-btn icon-btn--glass recipe-photo__left" aria-label={t('app.back')} onClick={() => navigate(-1)}>
            <Icon name="back" />
          </button>
        )}>
        {(recipe) => recipe.household_id === household!.id && (
          <div className="recipe-page__more">
            <Button variant="danger" onClick={() => void remove(recipe)}>{t('recipe.remove')}</Button>
          </div>
        )}
      </RecipeView>

      <div className="bottom-action">
        <Button block onClick={() => navigate(`/recipes/${id}/cook`)}><Icon name="pot" /> {t('tonight.startCooking')}</Button>
      </div>
    </main>
  );
}
