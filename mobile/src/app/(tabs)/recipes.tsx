// The Recipes tab: the household's library in a two-column grid, in a new
// order each day, with search, the collection chips and the facet chips.
// Web: web/src/screens/recipes/Recipes.tsx (order and search: @web/lib/library.ts).
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fitsDiet } from '@logic/deck.ts';
import { RECIPE_FILTERS, type RecipeFilter } from '@logic/facets.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { todayIn, useCatalog, useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { useDiet } from '@web/lib/diet.ts';
import { effortLabels } from '@web/lib/facets.ts';
import { dailyOrder, LIBRARY_FILTERS, LIBRARY_SELECT, searchLibrary, type LibraryFilter, type LibraryRow } from '@web/lib/library.ts';
import { myPlate } from '@web/lib/portion.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import { toggled } from '@web/lib/sets.ts';
import { useTags } from '@web/lib/tags.ts';
import {
  Button, Chip, Icon, List, ListRow, Press, RecipePhoto, SearchField, Sheet, SheetHeader, Spinner, T, TabHeader, Tag,
} from '@/components/ui.tsx';
import { CopiedLink } from '@/features/recipes/CopiedLink.tsx';
import { radius, space, touch, useTheme } from '@/theme/index.tsx';

/**
 * A row of chips that scrolls sideways, edge to edge. It fades out at both
 * edges (over its padding), so a chip running off the screen reads as "more
 * this way" rather than clipped. Web: .chips--fade.
 */
function ChipRow({ children, label }: { children: React.ReactNode; label?: string }) {
  const { c } = useTheme();
  const fade = (side: 'left' | 'right') => ({
    position: 'absolute' as const, top: 0, bottom: 0, [side]: 0, width: space(7),
    backgroundImage: `linear-gradient(to ${side === 'left' ? 'right' : 'left'}, ${c.paper}, ${c.paper}00)`,
  });
  return (
    <View style={{ marginHorizontal: -space(7) }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label}
        style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(7), paddingVertical: 3 }}>
        {children}
      </ScrollView>
      <View pointerEvents="none" style={fade('left')} />
      <View pointerEvents="none" style={fade('right')} />
    </View>
  );
}

export default function RecipesScreen() {
  const i18n = useI18n();
  const { t, tn } = i18n;
  /** A tile's facts on one line: "38 min · 590 kcal · 37 g prot." (my plate's kcal and protein). */
  const facts = (minutes: number | null, plate: { kcal: number; protein_g: number } | null | undefined) => [
    minutes && `${minutes} min`,
    plate?.kcal && t('recipe.kcal', { n: Math.round(plate.kcal) }),
    plate?.protein_g && t('recipe.protein', { n: Math.round(plate.protein_g) }),
  ].filter(Boolean).join(' · ');
  const { c, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { household, goals } = useSession();
  const { tags } = useTags(household!.id);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [facets, setFacets] = useState<Set<RecipeFilter>>(new Set());
  const catalog = useCatalog();
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { data, loading, reload } = useLive<LibraryRow[]>(`recipes:${household!.id}`, async () =>
    must(await supabase.from('library_recipes').select(LIBRARY_SELECT).order('created_at', { ascending: false })) as LibraryRow[],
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

  const ready = !((loading && !data) || !catalog || !diet);
  const filters: LibraryFilter[] = LIBRARY_FILTERS;
  const header = (
    <View>
      <TabHeader title={t('recipes.title')} right={(
        <Press accessibilityLabel={t('recipes.add')} onPress={() => setAdding(true)}
          style={{ width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, boxShadow: shadow.accent }}>
          <Icon name="plus" size={26} strokeWidth={2.4} color={c['on-accent']} />
        </Press>
      )} />
      <View style={{ gap: space(5) }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('recipes.search')} label={t('recipes.search')} />
        <ChipRow>
          {filters.map((f) => <Chip key={f} pressed={filter === f} onPress={() => setFilter(f)}>{t(f === 'all' ? 'recipes.all' : `collection.${f}`)}</Chip>)}
        </ChipRow>
        <ChipRow label={t('recipes.filters')}>
          {facetChoices.map((f) => <Chip key={f} pressed={facets.has(f)} onPress={() => toggle(f)}>{t(`recipes.${f}`)}</Chip>)}
        </ChipRow>
        {!ready && <Spinner />}
        {ready && (facets.size > 0 || filter !== 'all' || query.trim()) ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
            <T v="label" color="muted">{tn('recipes.count', shown.length)}</T>
            {facets.size > 0 && <Button small variant="text" onPress={() => setFacets(new Set())}>{t('recipes.clear')}</Button>}
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <FlatList
        // An odd last tile keeps its column's width: a blank cell beside it.
        data={ready ? (shown.length % 2 ? [...shown, null] : shown) : []}
        keyExtractor={(r) => r?.id ?? 'blank'}
        numColumns={2}
        columnWrapperStyle={{ gap: space(4) }}
        contentContainerStyle={{ paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(7) + 110, gap: space(5) }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListEmptyComponent={ready ? <T color="muted" center>{t('recipes.empty')}</T> : undefined}
        onRefresh={() => {
          setRefreshing(true);
          void reload().finally(() => setRefreshing(false));
        }}
        refreshing={refreshing}
        initialNumToRender={8}
        renderItem={({ item: r }) => {
          if (!r) return <View style={{ flex: 1 }} />;
          // My plate, as on the recipe page: the recipe's serving times my servings.
          const plate = myPlate(r, goals);
          const effort = effortLabels(r.equipment, i18n);
          return (
            <Press accessibilityRole="link" onPress={() => router.push(`/recipes/${r.id}`)}
              style={{ flex: 1, backgroundColor: c.surface, borderRadius: radius.xl, boxShadow: shadow.card, overflow: 'hidden' }}>
              <View>
                <RecipePhoto recipe={r} thumb style={{ aspectRatio: 4 / 3, width: '100%' }} />
                {(r.collection === 'our_import' || r.collection === 'our_recipe') && (
                  <View style={{ position: 'absolute', top: space(3), left: space(3), paddingVertical: 2, paddingHorizontal: space(3), borderRadius: 999, backgroundColor: c.glass }}>
                    <T v="caption" color="ink-2">{t(r.collection === 'our_recipe' ? 'recipes.ours' : 'recipes.imported')}</T>
                  </View>
                )}
              </View>
              <View style={{ flex: 1, padding: space(4), gap: space(2) }}>
                <T v="callout" weight="600" numberOfLines={2}>{recipeTitle(r, i18n.locale)}</T>
                {/* Inline, not pills: a tile is too narrow for them. */}
                <T v="callout" color="muted">{facts(r.total_min, plate)}</T>
                {/* Always there, empty or not, so every card has the same structure. */}
                <T v="caption" color="muted" numberOfLines={1} style={{ marginTop: 'auto' }}>{effort.join(' · ') || ' '}</T>
              </View>
            </Press>
          );
        }}
      />

      <Sheet open={adding} onClose={() => setAdding(false)} label={t('import.newTitle')}>
        <SheetHeader title={t('import.newTitle')} subtitle={t('import.how')} />
        <CopiedLink open={adding} onImport={(url) => { setAdding(false); router.push({ pathname: '/recipes/new', params: { url } }); }} />
        {/* The same menu card as on Nous: rows in one list, each with its icon tile. */}
        <List>
          <ListRow tile="accent" icon={<Icon name="link" size={18} color={c['accent-text']} />} chevron
            onPress={() => { setAdding(false); router.push('/recipes/new?mode=link'); }}
            title={(
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(2) }}>
                <T weight="600">{t('import.fromLink')}</T>
                <Tag tone="success">{t('import.fastest')}</Tag>
              </View>
            )}
            meta={t('import.fromLinkHint')} />
          <ListRow tile="accent" icon={<Icon name="pencil" size={18} color={c['accent-text']} />} chevron
            onPress={() => { setAdding(false); router.push('/recipes/new?mode=type'); }}
            title={t('import.write')} meta={t('import.writeHint')} />
        </List>
      </Sheet>
    </View>
  );
}
