// A recipe from the Recipes tab (RecipeView, as in a deck); Cook and Plan for
// a day at the bottom. Web: web/src/screens/recipes/Recipe.tsx.
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import type { Recipe } from '@web/lib/types.ts';
import { Button, confirmSheet, IconButton, useBack } from '@/components/ui.tsx';
import { PlanSheet } from '@/features/recipes/PlanSheet.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { household } = useSession();
  const router = useRouter();
  const back = useBack('/recipes');
  const save = useSave();
  const [planning, setPlanning] = useState(false);

  const remove = async (recipe: Recipe) => {
    if (!(await confirmSheet(t('recipe.removeConfirm'), { confirmLabel: t('app.delete') }))) return;
    if (await save(supabase.from('recipes').delete().eq('id', recipe.id))) router.replace('/recipes');
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <RecipeView id={id} bottomInset={52 + space(8)}
        leading={<IconButton name="back" filled strokeWidth={2.6} label={t('app.back')} onPress={back} />}
        bottom={(recipe) => (
          <>
            {/* Kept in reach: planning is the page's point; cooking right now stays one tap away. */}
            <View style={{
              position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: space(4),
              paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: insets.bottom + space(5), backgroundColor: c.paper,
            }}>
              <Button variant="secondary" icon="pot" strokeWidth={2.5} onPress={() => router.push(`/recipes/${id}/cook`)}>{t('recipe.cookNow')}</Button>
              <Button icon="calendar" strokeWidth={2.5} disabled={!recipe} onPress={() => setPlanning(true)} style={{ flex: 1 }}>
                {t('recipe.planForDay')}
              </Button>
            </View>
            {recipe && <PlanSheet open={planning} onClose={() => setPlanning(false)} recipe={recipe} />}
          </>
        )}>
        {(recipe) => recipe.household_id === household!.id && (
          <View style={{ alignItems: 'flex-start', marginTop: space(6) }}>
            <Button variant="danger" onPress={() => void remove(recipe)}>{t('recipe.remove')}</Button>
          </View>
        )}
      </RecipeView>
    </View>
  );
}
