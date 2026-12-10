import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Icon } from '../../components/Icon.tsx';
import { RecipeView } from '../../components/RecipeView.tsx';
import { Button, confirmSheet } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSave } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { supabase } from '../../lib/supabase.ts';
import type { Recipe } from '../../lib/types.ts';
import { PlanSheet } from './PlanSheet.tsx';

/** A recipe from the Recipes tab (RecipeView, as in a deck); Cook and Plan for a day at the bottom. */
export function RecipeScreen() {
  const { id } = useParams();
  const { t } = useI18n();
  const { household } = useSession();
  const navigate = useNavigate();
  const save = useSave();
  const [planning, setPlanning] = useState(false);

  const remove = async (recipe: Recipe) => {
    if (!(await confirmSheet(t('recipe.removeConfirm'), { confirmLabel: t('app.delete') }))) return;
    if (await save(supabase.from('recipes').delete().eq('id', recipe.id))) navigate('/recipes', { replace: true });
  };

  return (
    <main className="recipe-page">
      <RecipeView id={id!}
        leading={(
          <button type="button" className="icon-btn icon-btn--glass recipe-photo__left" aria-label={t('app.back')} onClick={() => navigate(-1)}>
            <Icon name="back" strokeWidth={2.6} />
          </button>
        )}
        bottom={(recipe) => (
          <>
            {/* Planning is the page's point; cooking right now stays one tap away. */}
            <div className="bottom-action recipe-page__actions">
              <Button variant="secondary" onClick={() => navigate(`/recipes/${id}/cook`)}>
                <Icon name="pot" size={20} strokeWidth={2.5} /> {t('recipe.cookNow')}
              </Button>
              <Button disabled={!recipe} onClick={() => setPlanning(true)}>
                <Icon name="calendar" size={20} strokeWidth={2.5} /> {t('recipe.planForDay')}
              </Button>
            </div>
            {recipe && <PlanSheet open={planning} onClose={() => setPlanning(false)} recipe={recipe} />}
          </>
        )}>
        {(recipe) => recipe.household_id === household!.id && (
          <div className="recipe-page__more">
            <Button variant="danger" onClick={() => void remove(recipe)}>{t('recipe.remove')}</Button>
          </div>
        )}
      </RecipeView>
    </main>
  );
}
