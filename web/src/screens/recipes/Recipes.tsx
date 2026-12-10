import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CopiedLink } from '../../components/CopiedLink.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Button, Chip, ListRow, RecipeThumb, Screen, SearchField, Sheet, SheetHeader, Spinner, TabHeader, Tag } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { recipeTitle } from '../../lib/recipeText.ts';
import { myPlate } from '../../lib/portion.ts';
import { fitsDiet } from '@logic/deck.ts';
import { RECIPE_FILTERS, type RecipeFilter } from '@logic/facets.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { effortLabels } from '../../lib/facets.ts';
import { dailyOrder, LIBRARY_FILTERS, LIBRARY_SELECT, searchLibrary, type LibraryFilter as Filter, type LibraryRow as Row } from '../../lib/library.ts';
import { useDiet } from '../../lib/diet.ts';
import { todayIn, useCatalog, useLive } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { toggled } from '../../lib/sets.ts';
import { must, supabase } from '../../lib/supabase.ts';
import { useTags } from '../../lib/tags.ts';

export function RecipesScreen() {
  const i18n = useI18n();
  const { t, tn } = i18n;
  /** A tile's facts on one line: "38 min · 590 kcal · 37 g prot." (my plate's kcal and protein). */
  const facts = (minutes: number | null, plate: { kcal: number; protein_g: number } | null | undefined) => [
    minutes && `${minutes} min`,
    plate?.kcal && t('recipe.kcal', { n: Math.round(plate.kcal) }),
    plate?.protein_g && t('recipe.protein', { n: Math.round(plate.protein_g) }),
  ].filter(Boolean).join(' · ');
  const { household, goals } = useSession();
  const { tags } = useTags(household!.id);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [facets, setFacets] = useState<Set<RecipeFilter>>(new Set());
  const catalog = useCatalog();
  const [adding, setAdding] = useState(false);

  const { data, loading } = useLive<Row[]>(`recipes:${household!.id}`, async () =>
    must(await supabase.from('library_recipes').select(LIBRARY_SELECT).order('created_at', { ascending: false })) as Row[],
  [{ table: 'recipes', filter: `household_id=eq.${household!.id}` }]);

  // Per render, not memoised: the day changes at midnight with the screen open.
  const day = todayIn(household!.timezone);
  // Only what this person eats: a vegetarian never sees the household's steak. The catalogue keeps every ingredient.
  const diet = useDiet();
  const library = useMemo(() => (data && catalog && diet
    ? data.filter((r) => fitsDiet(dietClassOf(r.recipe_ingredients.map((i) => catalog.find(i.name))), diet, r.tags))
    : []), [data, catalog, diet]);
  const ordered = useMemo(() => dailyOrder(library, day), [library, day]);
  // Facet chips that would show everything (veggie for a vegetarian) or nothing (fish for one) are left out.
  const facetChoices = RECIPE_FILTERS.filter((f) => !(diet === 'vegetarian' && (f === 'veggie' || f === 'fish')));

  const shown = useMemo(
    () => (catalog ? searchLibrary(ordered, { query, filter, facets, catalog, tags }) : []),
    [ordered, query, filter, facets, catalog, tags],
  );

  const toggle = (f: RecipeFilter) => setFacets((cur) => toggled(cur, f));

  const filters: Filter[] = LIBRARY_FILTERS;
  return (
    <Screen>
      <TabHeader overline={data && catalog && diet ? tn('recipes.count', library.length) : undefined} title={t('recipes.title')} right={
        <button type="button" className="fab" aria-label={t('recipes.add')} onClick={() => setAdding(true)}>
          <Icon name="plus" size={26} strokeWidth={2.4} />
        </button>
      } />
      <div className="stack">
        <SearchField value={query} onChange={setQuery} placeholder={t('recipes.search')} label={t('recipes.search')} />
        <div className="chips chips--scroll chips--fade">
          {filters.map((f) => <Chip key={f} pressed={filter === f} onClick={() => setFilter(f)}>{t(f === 'all' ? 'recipes.all' : `collection.${f}`)}</Chip>)}
        </div>
        <div className="chips chips--scroll chips--fade" role="group" aria-label={t('recipes.filters')}>
          {facetChoices.map((f) => <Chip key={f} pressed={facets.has(f)} onClick={() => toggle(f)}>{t(`recipes.${f}`)}</Chip>)}
        </div>
        {(loading && !data) || !catalog || !diet ? <Spinner /> : (
          <>
            {(facets.size > 0 || filter !== 'all' || query.trim()) && (
              <div className="row row--between">
                <span className="t-label muted">{tn('recipes.count', shown.length)}</span>
                {facets.size > 0 && <Button small variant="text" onClick={() => setFacets(new Set())}>{t('recipes.clear')}</Button>}
              </div>
            )}
            {shown.length === 0 ? <p className="muted center">{t('recipes.empty')}</p> : (
              <div className="grid">
                {shown.map((r) => {
                  // My plate, as on the recipe page: the recipe's serving times my servings.
                  const plate = myPlate(r, goals);
                  const effort = effortLabels(r.equipment, i18n);
                  return (
                    <Link key={r.id} to={`/recipes/${r.id}`} className="tile">
                      <div className="tile__image">
                        <RecipeThumb recipe={r} />
                        {(r.collection === 'our_import' || r.collection === 'our_recipe') && (
                          <span className="tile__badge">{t(r.collection === 'our_recipe' ? 'recipes.ours' : 'recipes.imported')}</span>
                        )}
                      </div>
                      <div className="tile__body">
                        <span className="tile__title">{recipeTitle(r, i18n.locale)}</span>
                        <span className="t-callout muted">{facts(r.total_min, plate)}</span>
                        {/* Always there, empty or not, so every card has the same structure. */}
                        <span className="tile__gear t-caption muted">{effort.join(' · ')}</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} label={t('import.newTitle')}>
        <SheetHeader title={t('import.newTitle')} subtitle={t('import.how')} />
        <CopiedLink open={adding} onImport={(url) => navigate(`/recipes/new?url=${encodeURIComponent(url)}`)} />
        {/* The same menu card as on Nous: rows in one list, each with its icon tile. */}
        <div className="list">
          <ListRow tile="accent" icon={<Icon name="link" size={18} />} onClick={() => navigate('/recipes/new?mode=link')}
            title={<span className="row">{t('import.fromLink')} <Tag tone="success">{t('import.fastest')}</Tag></span>}
            meta={t('import.fromLinkHint')} chevron />
          <ListRow tile="accent" icon={<Icon name="pencil" size={18} />} onClick={() => navigate('/recipes/new?mode=type')}
            title={t('import.write')} meta={t('import.writeHint')} chevron />
        </div>
      </Sheet>
    </Screen>
  );
}
