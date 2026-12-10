// "What did you eat?" (web/src/components/PickRecipeSheet.tsx): a past evening
// with no dinner logged gets one; tonight or a later evening, "Choose a
// dinner" plans one without a deck. Dishes the household has had come first,
// then the rest of the library A to Z.
import { useMemo, useState } from 'react';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { allTitles, recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe } from '@web/lib/types.ts';
import { List, ListRow, RecipePhoto, SearchField, Sheet, SheetHeader, Spinner, T } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

type PickRow = Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags'>;
const normalise = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Rows shown at once: enough to scroll, few enough to stay quick. */
const SHOWN = 60;

export function PickRecipeSheet({ open, onClose, onPick, title }: {
  open: boolean;
  onClose: () => void;
  onPick: (recipeId: string) => void;
  /** The sheet's title; "What did you eat?" by default. */
  title?: string;
}) {
  const { t } = useI18n();
  const heading = title ?? t('calendar.pickTitle');
  return (
    <Sheet open={open} onClose={onClose} label={heading} full>
      {open && <PickList onPick={onPick} title={heading} />}
    </Sheet>
  );
}

/** A recipe's small square photo, for list rows. */
export function RowThumb({ recipe, size = 40 }: { recipe: { title: string; tags: string[]; image_path: string | null }; size?: number }) {
  return <RecipePhoto recipe={recipe} thumb emojiSize={size / 2} style={{ width: size, height: size, borderRadius: size >= 44 ? 12 : 10 }} />;
}

function PickList({ onPick, title }: { onPick: (recipeId: string) => void; title: string }) {
  const { t, locale } = useI18n();
  const { household } = useSession();
  const [query, setQuery] = useState('');
  const { data } = useLive<{ recipes: PickRow[]; had: Map<string, number> }>(`pick-recipe:${household!.id}`, async () => {
    const [recipes, meals] = await Promise.all([
      supabase.from('library_recipes').select('id, title, language, translations, image_path, tags'),
      supabase.from('meals').select('recipe_id').eq('household_id', household!.id).neq('status', 'skipped'),
    ]);
    const had = new Map<string, number>();
    for (const m of must(meals) as { recipe_id: string }[]) had.set(m.recipe_id, (had.get(m.recipe_id) ?? 0) + 1);
    return { recipes: must(recipes) as PickRow[], had };
  });

  const shown = useMemo(() => {
    if (!data) return [];
    const words = normalise(query).split(/\s+/).filter(Boolean);
    return data.recipes
      .filter((r) => words.every((w) => normalise(allTitles(r).join(' ')).includes(w)))
      .sort((a, b) => (data.had.get(b.id) ?? 0) - (data.had.get(a.id) ?? 0)
        || recipeTitle(a, locale).localeCompare(recipeTitle(b, locale), locale))
      .slice(0, SHOWN);
  }, [data, query, locale]);

  return (
    <>
      <SheetHeader title={title} />
      <SearchField value={query} onChange={setQuery} placeholder={t('calendar.search')} label={t('calendar.search')}
        onEnter={() => shown[0] && onPick(shown[0].id)} />
      {!data ? <Spinner /> : shown.length === 0 ? <T color="muted" style={{ marginTop: space(5) }}>{t('calendar.noResults')}</T> : (
        <List style={{ marginTop: space(5) }}>
          {shown.map((r) => (
            <ListRow key={r.id} onPress={() => onPick(r.id)} icon={<RowThumb recipe={r} />} title={recipeTitle(r, locale)} />
          ))}
        </List>
      )}
    </>
  );
}
