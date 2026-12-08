// Allergies on Nous (the web app's components/Allergies.tsx): everyone's, as
// tags by person, and a sheet to edit your own: the EU's 14 allergens, an
// ingredient group ("Cheese (all)") or any catalogue item. Each allergen
// stands for its linked ingredients and preparations; the screens never explain that.
import { useState } from 'react';
import { View } from 'react-native';
import { productName, searchGroups, type IngredientGroup } from '@logic/products.ts';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from '@web/lib/products.ts';
import {
  Avatar, Button, Card, Chip, Icon, List, ListRow, Press, SearchField, Section, Sheet, SheetHeader, T, Tag, toast,
} from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

interface Allergen {
  key: string;
  name_fr: string;
  name_en: string;
}

interface MemberAllergy {
  id: string;
  user_id: string;
  allergen: string | null;
  ingredient: string | null;
  group_key: string | null;
}

export function useAllergies() {
  const { household } = useSession();
  return useLive<{ allergens: Allergen[]; mine: MemberAllergy[] }>(`allergies:${household!.id}`, async () => {
    const [a, m] = await Promise.all([
      supabase.from('allergens').select('key, name_fr, name_en').order('position'),
      supabase.from('member_allergies').select('id, user_id, allergen, ingredient, group_key').order('created_at'),
    ]);
    return { allergens: must(a) as Allergen[], mine: must(m) as MemberAllergy[] };
  }, [{ table: 'member_allergies' }]);
}

export function AllergiesCard() {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { userId, members, household, memberName, memberColor } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data, reload } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const [open, setOpen] = useState(false);

  const label = (a: MemberAllergy) => {
    if (a.allergen) {
      const x = data?.allergens.find((e) => e.key === a.allergen);
      return x ? (locale === 'fr' ? x.name_fr : x.name_en) : a.allergen;
    }
    if (a.group_key) {
      const g = groups?.find((x) => x.key === a.group_key);
      return g ? groupName(g, locale) : a.group_key;
    }
    const p = a.ingredient ? catalog?.index.ofIngredient(a.ingredient) : undefined;
    return p ? productName(p, locale) : a.ingredient ?? '';
  };
  // You first, then the others.
  const people = [...members].sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : 0));
  const any = (data?.mine.length ?? 0) > 0;

  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={t('allergies.title')}>
        <Card style={{ gap: space(3) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T v="headline">{t('allergies.title')}</T>
            <Icon name="chevron" size={18} color={c.faint} />
          </View>
          {any ? (
            <ChipRow>
              {people.flatMap((m) => (data?.mine ?? []).filter((a) => a.user_id === m.user_id).map((a, k) => (
                <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                  {k === 0 && <Avatar name={memberName(m.user_id)} color={memberColor(m.user_id)} size="sm" />}
                  <Tag tone={m.user_id === userId ? 'accent' : 'iris'}>{label(a)}</Tag>
                </View>
              )))}
            </ChipRow>
          ) : <T v="callout" color="muted">{t('allergies.none')}</T>}
        </Card>
      </Press>
      <AllergiesSheet open={open} onClose={() => { setOpen(false); void reload(); }} label={label} />
    </>
  );
}

function AllergiesSheet({ open, onClose, label }: { open: boolean; onClose: () => void; label: (a: MemberAllergy) => string }) {
  const { t, locale } = useI18n();
  const { userId, household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data, set } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const save = useSave();
  const [query, setQuery] = useState('');
  const mine = (data?.mine ?? []).filter((a) => a.user_id === userId);
  const custom = mine.filter((a) => a.ingredient || a.group_key);

  const add = async (fields: { allergen?: string; ingredient?: string; group_key?: string }) => {
    const { data: row, error } = await supabase.from('member_allergies').insert(fields).select('id, user_id, allergen, ingredient, group_key').single();
    if (error || !row) toast(t('app.error'));
    else set((d) => d && { ...d, mine: [...d.mine, row as MemberAllergy] });
  };
  const remove = async (a: MemberAllergy) => {
    set((d) => d && { ...d, mine: d.mine.filter((x) => x.id !== a.id) });
    await save(supabase.from('member_allergies').delete().eq('id', a.id));
  };

  // Catalogue items that stand for an ingredient, not already chosen.
  const taken = new Set(custom.map((a) => a.ingredient));
  const results = searchProducts(catalog, query, { limit: 6 }).results.filter((p) => p.ingredient && !taken.has(p.ingredient));
  // Groups first ("Cheese (all)"), as in the never search.
  const takenGroups = new Set(custom.map((a) => a.group_key));
  const groupResults = searchGroups(groups ?? [], query).filter((g) => !takenGroups.has(g.key));
  const addGroup = (g: IngredientGroup) => { void add({ group_key: g.key }); setQuery(''); };

  return (
    <Sheet open={open} onClose={onClose} label={t('allergies.yours')} full>
      <SheetHeader title={t('allergies.yours')} action={<Button small variant="text" onPress={onClose}>{t('app.done')}</Button>} />
      <Section label={t('allergies.common')} flush>
        <ChipRow>
          {(data?.allergens ?? []).map((a) => {
            const chosen = mine.find((m) => m.allergen === a.key);
            return (
              <Chip key={a.key} pressed={!!chosen} onPress={() => void (chosen ? remove(chosen) : add({ allergen: a.key }))}>
                {locale === 'fr' ? a.name_fr : a.name_en}
              </Chip>
            );
          })}
        </ChipRow>
      </Section>
      <Section label={t('allergies.others')}>
        <View style={{ gap: space(4) }}>
          {custom.length > 0 && (
            <ChipRow>
              {custom.map((a) => (
                <Chip key={a.id} pressed onRemove={() => void remove(a)} removeLabel={`${t('app.delete')} ${label(a)}`}>{label(a)}</Chip>
              ))}
            </ChipRow>
          )}
          <SearchField value={query} onChange={setQuery} placeholder={t('allergies.search')} label={t('allergies.search')}
            onEnter={() => (groupResults[0] ? addGroup(groupResults[0])
              : results[0] && void add({ ingredient: results[0].ingredient! }).then(() => setQuery('')))} />
          {query.trim() !== '' && results.length + groupResults.length > 0 && (
            <List>
              {groupResults.map((g) => (
                <ListRow key={g.key} title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
                  trailing={<Icon name="plus" size={20} />} onPress={() => addGroup(g)} />
              ))}
              {results.map((p) => (
                <ListRow key={p.id} title={productName(p, locale)} trailing={<Icon name="plus" size={20} />}
                  onPress={() => { void add({ ingredient: p.ingredient! }); setQuery(''); }} />
              ))}
            </List>
          )}
        </View>
      </Section>
    </Sheet>
  );
}
