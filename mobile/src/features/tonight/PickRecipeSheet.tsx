// "What did you eat?": a past evening
// with no dinner logged gets one. Dishes the household has had come first,
// then the rest of the library A to Z.
import { useMemo, useState } from 'react';
import { foldKey } from '@logic/text.ts';
import { SEARCH_DEBOUNCE_MS, todayIn, useDebounced, useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { allTitles, recipeTitle } from '@shared/lib/recipeText.ts';
import { addDays } from '@shared/lib/dates.ts';
import { useLibrary } from '@shared/lib/library.ts';
import { List, ListRow, RecipePhoto, SearchField, Sheet, SheetHeader, Spinner, T } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

/** Rows shown at once: enough to scroll, few enough to stay quick. */
const SHOWN = 60;

export function PickRecipeSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (recipeId: string) => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('calendar.pickTitle')} full>
      {open && <PickList onPick={onPick} />}
    </Sheet>
  );
}

/** A recipe's small square photo, for list rows. */
export function RowThumb({ recipe, size = 40 }: { recipe: { title: string; tags: string[]; image_path: string | null }; size?: number }) {
  return <RecipePhoto recipe={recipe} thumb emojiSize={size / 2} style={{ width: size, height: size, borderRadius: size >= 44 ? 12 : 10 }} />;
}

/** How far back "dishes you've had" looks: a year of dinners, at most one a day. */
const HAD_DAYS = 365;

function PickList({ onPick }: { onPick: (recipeId: string) => void }) {
  const { t, locale } = useI18n();
  const { household } = useSession();
  const [query, setQuery] = useState('');
  const search = useDebounced(query, SEARCH_DEBOUNCE_MS);
  // The Recipes tab's library: one download shared by both.
  const { data: library } = useLibrary(household!.id);
  const { data: had } = useLive<Map<string, number>>(`pick-had:${household!.id}`, async () => {
    const since = addDays(todayIn(household!.timezone), -HAD_DAYS);
    const meals = must(await supabase.from('meals').select('recipe_id').eq('household_id', household!.id)
      .neq('status', 'skipped').gte('for_date', since).order('for_date', { ascending: false }).limit(HAD_DAYS)) as { recipe_id: string }[];
    const counts = new Map<string, number>();
    for (const m of meals) counts.set(m.recipe_id, (counts.get(m.recipe_id) ?? 0) + 1);
    return counts;
  });
  // Each row's titles in every language, folded once for the search.
  const recipes = useMemo(() => library?.map((r) => ({ row: r, hay: foldKey(allTitles(r).join(' ')) })) ?? null, [library]);

  const shown = useMemo(() => {
    if (!recipes) return [];
    const words = foldKey(search).split(' ').filter(Boolean);
    const count = (id: string) => had?.get(id) ?? 0;
    return recipes
      .filter((r) => words.every((w) => r.hay.includes(w)))
      .map((r) => r.row)
      .sort((a, b) => count(b.id) - count(a.id) || recipeTitle(a, locale).localeCompare(recipeTitle(b, locale), locale))
      .slice(0, SHOWN);
  }, [recipes, had, search, locale]);
  return (
    <>
      <SheetHeader title={t('calendar.pickTitle')} />
      <SearchField value={query} onChange={setQuery} placeholder={t('calendar.search')} label={t('calendar.search')}
        onEnter={() => shown[0] && onPick(shown[0].id)} />
      {!recipes ? <Spinner /> : shown.length === 0 ? <T color="muted" style={{ marginTop: space(5) }}>{t('calendar.noResults')}</T> : (
        <List style={{ marginTop: space(5) }}>
          {shown.map((r) => (
            <ListRow key={r.id} onPress={() => onPick(r.id)} icon={<RowThumb recipe={r} />} title={recipeTitle(r, locale)} />
          ))}
        </List>
      )}
    </>
  );
}
