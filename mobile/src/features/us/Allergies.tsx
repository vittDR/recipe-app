// Allergies on Nous: everyone's, as
// tags by person, and a sheet to edit your own: the region's major allergens (the EU's 14, the US's 9) then the rest, an
// ingredient group ("Cheese (all)") or any catalogue item. Each allergen
// stands for its linked ingredients and preparations; the screens never explain that.
// NoEatPicker is the "I don't eat…" step's picker, shared with Us.
import { useState } from 'react';
import { View } from 'react-native';
import { searchGroups, type IngredientGroup } from '@logic/products.ts';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { allergyLabel, useAllergies, useNoEat, type MemberAllergy, type NoEatExtra } from '@shared/lib/noEat.ts';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from '@shared/lib/products.ts';
import { Avatar, Card, Chip, ChipRow, Icon, Press, SearchField, Section, Sheet, SheetHeader, T, Tag, toast } from '@/components/ui.tsx';
import { StepGroup } from '@/features/onboarding/Step.tsx';
import { PickResults } from './PickResults.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export { useAllergies };

export function AllergiesCard() {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { userId, members, household, memberName, memberColor } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data, reload } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const [open, setOpen] = useState(false);

  const label = (a: MemberAllergy) => allergyLabel(a, { allergens: data?.allergens, groups, catalog }, locale);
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
      <SheetHeader title={t('allergies.yours')} onDone={onClose} />
      {/* The region's major allergens (the EU's 14, the US's 9), then the rest. */}
      {([true, false] as const).map((major) => {
        const shown = (data?.allergens ?? []).filter((a) => a.major === major);
        return shown.length > 0 && (
          <Section key={String(major)} label={t(major ? 'allergies.common' : 'allergies.otherAllergens')} flush={major}>
            <ChipRow>
              {shown.map((a) => {
                const chosen = mine.find((m) => m.allergen === a.key);
                return (
                  <Chip key={a.key} pressed={!!chosen} onPress={() => void (chosen ? remove(chosen) : add({ allergen: a.key }))}>
                    {groupName(a, locale)}
                  </Chip>
                );
              })}
            </ChipRow>
          </Section>
        );
      })}
      <Section label={t('allergies.others')}>
        <View style={{ gap: space(4) }}>
          {custom.length > 0 && (
            <ChipRow>
              {custom.map((a) => (
                <Chip key={a.id} pressed onRemove={() => void remove(a)}>{label(a)}</Chip>
              ))}
            </ChipRow>
          )}
          <SearchField value={query} onChange={setQuery} placeholder={t('allergies.search')} label={t('allergies.search')}
            onEnter={() => (groupResults[0] ? addGroup(groupResults[0])
              : results[0] && void add({ ingredient: results[0].ingredient! }).then(() => setQuery('')))} />
          {query.trim() !== '' && (
            <PickResults groups={groupResults} products={results} onGroup={addGroup}
              onProduct={(p) => { void add({ ingredient: p.ingredient! }); setQuery(''); }} />
          )}
        </View>
      </Section>
    </Sheet>
  );
}

/**
 * "I don't eat…": a search for anything, then two groups of one-tap chips,
 * each with its line icon: Allergies (the nine common allergens) and Often
 * skipped. Picks found by search show on, after the chips, with a remove
 * button. Used by the onboarding step and Us > Preferences > Allergies.
 */
export function NoEatPicker() {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const noEat = useNoEat(query, () => toast(t('app.error')));
  const { groups, products } = noEat.results;
  const extras = noEat.extras(locale);
  const pick = (run: Promise<void>) => { setQuery(''); void run; };

  const extraChip = (x: NoEatExtra) => (
    <Chip key={x.id} pressed onRemove={() => void x.remove()}>{x.label}</Chip>
  );

  return (
    <View style={{ gap: space(6) }}>
      <View style={{ gap: space(3) }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('allergies.searchAny')} label={t('allergies.searchAny')}
          onEnter={() => (groups[0] ? pick(noEat.addGroup(groups[0])) : products[0] && pick(noEat.addProduct(products[0])))} />
        {query.trim() !== '' && (
          groups.length + products.length > 0
            ? <PickResults groups={groups} products={products} onGroup={(g) => pick(noEat.addGroup(g))} onProduct={(p) => pick(noEat.addProduct(p))} />
            : <T v="callout" color="muted">{t('allergies.noResult')}</T>
        )}
      </View>
      <StepGroup label={t('allergies.title')}>
        <ChipRow>
          {noEat.allergyChips.map((c) => (
            <Chip key={c.key} pressed={c.on} icon={c.icon} iconSize={18} onPress={() => void noEat.toggle(c)}>
              {t(`allergies.chips.${c.key}`)}
            </Chip>
          ))}
          {extras.allergies.map(extraChip)}
        </ChipRow>
      </StepGroup>
      <StepGroup label={t('allergies.often')}>
        <ChipRow>
          {noEat.oftenChips.map((c) => (
            <Chip key={c.key} pressed={c.on} icon={c.icon} iconSize={18} onPress={() => void noEat.toggle(c)}>
              {t(`allergies.chips.${c.key}`)}
            </Chip>
          ))}
          {extras.never.map(extraChip)}
        </ChipRow>
        {noEat.garlic && <T v="footnote" color="muted" accessibilityRole="text">{t('tastes.garlicWarning')}</T>}
      </StepGroup>
    </View>
  );
}
