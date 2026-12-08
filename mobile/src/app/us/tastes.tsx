// Us > Your tastes (the web app's screens/onboarding/Tastes.tsx, `editing`):
// diet and the taste quiz, then "Never show me" (catalogue items or whole
// groups) and "I love". Something not in the catalogue yet becomes a
// household item first (the groceries' New item sheet).
import { useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { productName, searchGroups, type IngredientGroup, type Product } from '@logic/products.ts';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { avoidsGarlic, groupName, searchProducts, useGroceryCatalog, useIngredientGroups, type GroceryCatalog } from '@web/lib/products.ts';
import { TASTE_SUGGESTED, TASTE_SUGGESTED_GROUPS } from '@web/lib/tasteLists.ts';
import type { Diet, TasteRule } from '@web/lib/types.ts';
import { Button, Chip, CreateRow, Icon, List, ListRow, Screen, SearchField, Section, T, toast } from '@/components/ui.tsx';
import { CreateItemSheet } from '@/features/groceries/GrocerySheets.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

const RESULTS = 5;

/** A rule's name: its group or catalogue item in the app's language, else the text it was saved with. */
function useRuleName() {
  const { locale } = useI18n();
  const { household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  return (r: TasteRule) => {
    const g = r.group_key ? groups?.find((x) => x.key === r.group_key) : undefined;
    if (g) return groupName(g, locale);
    const p = r.product_id ? catalog?.index.get(r.product_id) : undefined;
    return p ? productName(p, locale) : r.value;
  };
}

function RuleList({ kind, rules, catalog, groups, onAdd, onAddGroup, onCreate, onRemove }: {
  kind: 'never' | 'love';
  rules: TasteRule[];
  catalog: GroceryCatalog | null;
  /** Ingredient groups on offer ("Pork (all)"); none for "I love". */
  groups: IngredientGroup[];
  onAdd: (p: Product) => void;
  onAddGroup: (g: IngredientGroup) => void;
  /** Not in the catalog yet: open the New catalog item sheet with this name. */
  onCreate: (name: string) => void;
  onRemove: (rule: TasteRule) => void;
}) {
  const { t, locale } = useI18n();
  const nameOf = useRuleName();
  const [query, setQuery] = useState('');
  const mine = rules.filter((r) => r.kind === kind);
  const have = new Set(mine.map((r) => r.product_id));
  const suggestions = catalog
    ? TASTE_SUGGESTED[kind].map((n) => catalog.index.find(n)).filter((p): p is Product => !!p && !have.has(p.id))
    : [];
  const haveGroups = new Set(mine.map((r) => r.group_key));
  const groupSuggestions = groups.filter((g) => TASTE_SUGGESTED_GROUPS.includes(g.key) && !haveGroups.has(g.key));
  const typed = query.trim();
  const { results: found, exact } = searchProducts(catalog, typed, { limit: RESULTS });
  const results = found.filter((p) => !have.has(p.id));
  const groupResults = searchGroups(groups, typed).filter((g) => !haveGroups.has(g.key));
  const label = t(kind === 'never' ? 'tastes.never' : 'tastes.love');
  const pick = (p: Product) => {
    onAdd(p);
    setQuery('');
  };
  const pickGroup = (g: IngredientGroup) => {
    onAddGroup(g);
    setQuery('');
  };
  const create = () => {
    onCreate(typed);
    setQuery('');
  };
  return (
    <Section label={label}>
      <View style={{ gap: space(4) }}>
        <ChipRow>
          {mine.map((r) => (
            <Chip key={r.id} pressed onRemove={() => onRemove(r)} removeLabel={`${t('app.delete')} ${nameOf(r)}`}>{nameOf(r)}</Chip>
          ))}
          {groupSuggestions.map((g) => (
            <Chip key={g.key} onPress={() => onAddGroup(g)}>{`+ ${groupName(g, locale)}`}</Chip>
          ))}
          {suggestions.map((p) => (
            <Chip key={p.id} onPress={() => onAdd(p)}>{`+ ${productName(p, locale)}`}</Chip>
          ))}
        </ChipRow>
        {kind === 'never' && avoidsGarlic(mine, catalog) && <T v="footnote" color="muted">{t('tastes.garlicWarning')}</T>}
        <SearchField value={query} onChange={setQuery} placeholder={t('tastes.addPlaceholder')} label={label}
          onEnter={() => (groupResults[0] ? pickGroup(groupResults[0]) : results[0] ? pick(results[0]) : typed && !exact && create())} />
        {typed !== '' && (groupResults.length > 0 || results.length > 0 || !exact) && (
          <List>
            {groupResults.map((g) => (
              <ListRow key={g.key} title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
                trailing={<Icon name="plus" size={20} />} onPress={() => pickGroup(g)} />
            ))}
            {results.map((p) => (
              <ListRow key={p.id} title={productName(p, locale)} trailing={<Icon name="plus" size={20} />} onPress={() => pick(p)} />
            ))}
            {!exact && (
              <CreateRow key="create" title={t('groceries.createRow', { name: typed })} meta={t('groceries.createRowHint')} onPress={create} />
            )}
          </List>
        )}
      </View>
    </Section>
  );
}

export default function UsTastes() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { userId, household, isCatalogAdmin } = useSession();
  const router = useRouter();
  const save = useSave();
  const { data: catalog, reload: reloadCatalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const [creating, setCreating] = useState<{ kind: 'never' | 'love'; name: string } | null>(null);
  const { data, reload } = useLive<TasteRule[]>(`tastes:${userId}`, async () =>
    must(await supabase.from('taste_rules').select('*').eq('user_id', userId!).order('created_at')) as TasteRule[]);
  const rules = data ?? [];

  const diet = (rules.find((r) => r.kind === 'diet')?.value ?? 'everything') as Diet;
  const addRule = async (kind: 'never' | 'love', value: string, productId: string) => {
    await save(supabase.from('taste_rules').upsert({ user_id: userId, kind, value, product_id: productId }, { onConflict: 'user_id,kind,value' }));
    await reload();
  };
  const add = (kind: 'never' | 'love', p: Product) => addRule(kind, p.name_fr, p.id);
  const addGroup = async (g: IngredientGroup) => {
    if (rules.some((r) => r.kind === 'never' && r.group_key === g.key)) return;
    await save(supabase.from('taste_rules').upsert({ user_id: userId, kind: 'never', value: g.name_fr, group_key: g.key }, { onConflict: 'user_id,kind,value' }));
    await reload();
  };
  // A new household item, as from the groceries search, then the rule on it.
  const create = async (kind: 'never' | 'love', { name, section, unit }: { name: string; section: string; unit: string | null }) => {
    setCreating(null);
    const store = section.startsWith('store:') ? section.slice('store:'.length) : null;
    const { data: id, error } = await supabase.rpc('create_household_product', {
      p_id: randomUUID(), p_name: name, p_aisle: store ? 'other' : section, p_unit: unit, p_store: store,
    });
    if (error || !id) {
      toast(t('app.error'));
      return;
    }
    await Promise.all([addRule(kind, name, id as string), reloadCatalog()]);
  };
  const remove = async (r: TasteRule) => {
    await save(supabase.from('taste_rules').delete().eq('id', r.id));
    await reload();
  };

  return (
    <Screen back="/us" title={t('tastes.title')} subtitle={t('tastes.subtitle')}
      footer={<Button block onPress={() => router.back()}>{t('app.done')}</Button>}>
      <List style={{ marginTop: space(7) }}>
        <ListRow key="diet" href="/us/diet" tile="sage" icon={<Icon name="leaf" size={18} color={c['sage-strong']} />} title={t('tastes.diet')}
          meta={t(`tastes.diets.${diet}`)} />
        <ListRow key="quiz" href="/us/quiz" tile="accent" icon={<Icon name="star" size={18} color={c['accent-text']} />} title={t('us.quizAgain')}
          meta={t('us.quizMeta')} />
      </List>
      <RuleList kind="never" rules={rules} catalog={catalog} groups={groups ?? []}
        onAdd={(p) => void add('never', p)} onAddGroup={(g) => void addGroup(g)} onCreate={(name) => setCreating({ kind: 'never', name })} onRemove={(r) => void remove(r)} />
      <RuleList kind="love" rules={rules} catalog={catalog} groups={[]}
        onAdd={(p) => void add('love', p)} onAddGroup={() => {}} onCreate={(name) => setCreating({ kind: 'love', name })} onRemove={(r) => void remove(r)} />
      <CreateItemSheet name={creating?.name ?? null} catalog={catalog} isAdmin={isCatalogAdmin} onClose={() => setCreating(null)}
        createLabel={t(creating?.kind === 'never' ? 'tastes.createAndNever' : 'tastes.createAndLove')}
        onCreate={(item) => creating && void create(creating.kind, item)}
        onUseExisting={(p) => { if (creating) void add(creating.kind, p); setCreating(null); }} />
    </Screen>
  );
}
