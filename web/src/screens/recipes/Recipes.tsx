import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Icon } from '../../components/Icon.tsx';
import { Button, Chip, ListRow, RecipeThumb, Screen, SearchField, Sheet, SheetHeader, Spinner, TabHeader, Tag } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { recipeTitle, allTitles } from '../../lib/recipeText.ts';
import { myPlate } from '../../lib/portion.ts';
import type { ClassifiableRow } from '@logic/classify.ts';
import { fitsDiet } from '@logic/deck.ts';
import { RECIPE_FILTERS, type RecipeFilter, matchesFilters } from '@logic/facets.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { effortLabels, facetsOf } from '../../lib/facets.ts';
import { useDiet } from '../../lib/diet.ts';
import { todayIn, useCatalog, useLive } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { must, supabase } from '../../lib/supabase.ts';
import { useTags } from '../../lib/tags.ts';
import { RECIPE_COLLECTIONS, type Recipe, type RecipeCollection } from '../../lib/types.ts';

type Filter = 'all' | RecipeCollection;
type Row = Recipe & { recipe_ingredients: ClassifiableRow['recipe_ingredients'] };

const normalise = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** FNV-1a: a stable number for a string. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const FRESH_MS = 2 * 86_400_000;

/**
 * The library in a new order each day, so other recipes come up, but the same
 * order all day (going back finds things where they were). Recipes the
 * household added in the last two days stay first, newest first.
 */
function dailyOrder<T extends Pick<Recipe, 'id' | 'household_id' | 'created_at'>>(rows: T[], day: string): T[] {
  const now = Date.now();
  // Only the household's own: the shared library can be (re)seeded any day.
  const fresh = (r: T) => r.household_id !== null && now - Date.parse(r.created_at) < FRESH_MS;
  const newest = rows.filter(fresh);
  const rest = rows.filter((r) => !fresh(r)).map((r) => [hash(`${day}:${r.id}`), r] as const);
  return [...newest, ...rest.sort((a, b) => a[0] - b[0]).map(([, r]) => r)];
}

export function RecipesScreen() {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const { household, goals } = useSession();
  const { tags } = useTags(household!.id);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [facets, setFacets] = useState<Set<RecipeFilter>>(new Set());
  const catalog = useCatalog();
  const [adding, setAdding] = useState(false);
  // My plate, as on the recipe page: the recipe's serving times my servings.
  const plateProtein = (r: Row) => myPlate(r, goals?.servings)?.protein_g;

  const { data, loading } = useLive<Row[]>(`recipes:${household!.id}`, async () =>
    must(await supabase.from('library_recipes').select('*, recipe_ingredients(name, quantity, unit, optional, is_staple, guessed)').order('created_at', { ascending: false })) as Row[],
  [{ table: 'recipes', filter: `household_id=eq.${household!.id}` }]);

  const day = useMemo(() => todayIn(household!.timezone), [household]);
  // Only what this person eats: a vegetarian never sees the household's steak. The catalogue keeps every ingredient.
  const diet = useDiet();
  const library = useMemo(() => (data && catalog && diet
    ? data.filter((r) => fitsDiet(dietClassOf(r.recipe_ingredients.map((i) => catalog.find(i.name))), diet))
    : []), [data, catalog, diet]);
  const ordered = useMemo(() => dailyOrder(library, day), [library, day]);
  // Facet chips that would show everything (veggie for a vegetarian) or nothing (fish for one) are left out.
  const facetChoices = RECIPE_FILTERS.filter((f) => !(diet === 'vegetarian' && (f === 'veggie' || f === 'fish')));

  const shown = useMemo(() => {
    // Every word must match the title, a tag or an ingredient, in either language: "quick chicken" and "poulet rapide" work.
    const words = normalise(query).split(/\s+/).filter(Boolean);
    if (!catalog) return [];
    return ordered.filter((r) => {
      if (filter !== 'all' && r.collection !== filter) return false;
      if (facets.size && !matchesFilters(facetsOf(r, r.recipe_ingredients, catalog), facets)) return false;
      const hay = normalise([
        ...allTitles(r),
        ...r.tags.flatMap((tag) => [tag, tags?.label(tag, 'en') ?? '', tags?.label(tag, 'fr') ?? '']),
        ...r.recipe_ingredients.flatMap((i) => [i.name, catalog.find(i.name)?.name_fr ?? '']),
      ].join(' '));
      return words.every((w) => hay.includes(w));
    });
  }, [ordered, query, filter, facets, catalog, tags]);

  const toggle = (f: RecipeFilter) => setFacets((cur) => {
    const next = new Set(cur);
    if (!next.delete(f)) next.add(f);
    return next;
  });

  const filters: Filter[] = ['all', ...RECIPE_COLLECTIONS];
  return (
    <Screen>
      <TabHeader overline={data && catalog && diet ? tn('recipes.count', library.length) : undefined} title={t('recipes.title')} right={
        <button type="button" className="fab" aria-label={t('recipes.add')} onClick={() => setAdding(true)}>
          <Icon name="plus" size={26} strokeWidth={2.4} />
        </button>
      } />
      <div className="stack">
        <SearchField value={query} onChange={setQuery} placeholder={t('recipes.search')} label={t('recipes.search')} />
        <div className="chips chips--scroll">
          {filters.map((f) => <Chip key={f} pressed={filter === f} onClick={() => setFilter(f)}>{t(f === 'all' ? 'recipes.all' : `collection.${f}`)}</Chip>)}
        </div>
        <div className="chips chips--scroll" role="group" aria-label={t('recipes.filters')}>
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
                {shown.map((r) => (
                  <Link key={r.id} to={`/recipes/${r.id}`} className="tile">
                    <div className="tile__image">
                      <RecipeThumb recipe={r} />
                      {(r.collection === 'our_import' || r.collection === 'our_recipe') && (
                        <span className="tile__badge">{t(r.collection === 'our_recipe' ? 'recipes.ours' : 'recipes.imported')}</span>
                      )}
                    </div>
                    <div className="tile__body">
                      <span className="tile__title">{recipeTitle(r, i18n.locale)}</span>
                      <span className="t-callout muted">
                        {[r.total_min && `${r.total_min} min`,
                          plateProtein(r) && t('recipe.protein', { n: Math.round(plateProtein(r)!) })].filter(Boolean).join(' · ')}
                      </span>
                      {effortLabels(r.equipment, i18n).length > 0 && (
                        <span className="t-caption muted">{effortLabels(r.equipment, i18n).join(' · ')}</span>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} label={t('import.newTitle')}>
        <SheetHeader title={t('import.newTitle')} subtitle={t('import.how')} />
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
