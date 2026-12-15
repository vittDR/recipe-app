// Add or edit a person who eats but doesn't choose (handoff v2, 04f; the web
// app's components/EaterSheet.tsx): name, age band (which sets the default
// portion), portion in quarter steps, and what they don't eat (the same
// allergens and catalogue search as a member's "Je ne mange pas", and
// ingredient groups they're allergic to). Onboarding (04e) and household settings.
import { useState } from 'react';
import { View } from 'react-native';
import { productName, searchGroups } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import {
  AGE_BANDS, DEFAULT_PORTION, type AgeBand, type Eater, PORTION_MAX, PORTION_MIN, PORTION_STEP, portionText,
} from '@web/lib/eaters.ts';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from '@web/lib/products.ts';
import { useRegion } from '@web/lib/region.ts';
import { allergensFor } from '@web/lib/tasteLists.ts';
import {
  Button, Chip, confirmSheet, Icon, IconButton, Input, List, ListRow, Press, SearchField, Sheet, T, toast,
} from '@/components/ui.tsx';
import { ChipRow, StepGroup } from '@/features/onboarding/Step.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { useAllergies } from './Allergies.tsx';

type Draft = { name: string; age_band: AgeBand; portion: number; allergens: string[]; never_products: string[]; allergy_groups: string[] };

const blank: Draft = { name: '', age_band: '4-8', portion: DEFAULT_PORTION['4-8'], allergens: [], never_products: [], allergy_groups: [] };

/** Cancel / Back on the left, the title centred, as the web sheet's head. */
function SheetHead({ left, onLeft, title }: { left: string; onLeft: () => void; title: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space(5), minHeight: 44 }}>
      <Button variant="text" onPress={onLeft} style={{ paddingHorizontal: 0 }}>{left}</Button>
      <T v="headline" center numberOfLines={1} accessibilityRole="header" style={{ flex: 1, marginRight: space(10) }}>{title}</T>
    </View>
  );
}

export function EaterSheet({ open, eater, onClose }: {
  open: boolean;
  /** Editing this one; null or absent: adding someone. */
  eater?: Eater | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { c, shadow } = useTheme();
  const { household } = useSession();
  const region = useRegion();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: allergies } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const [draft, setDraft] = useState<Draft>(blank);
  const [view, setView] = useState<'main' | 'exclusions'>('main');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  // Each opening starts from the person being edited, or blank, on the first page.
  const [openFor, setOpenFor] = useState<{ open: boolean; eater?: Eater | null }>({ open: false });
  if (openFor.open !== open || (open && openFor.eater !== eater)) {
    setOpenFor({ open, eater });
    if (open) {
      setDraft(eater ? {
        name: eater.name, age_band: eater.age_band, portion: eater.portion, allergens: eater.allergens, never_products: eater.never_products,
        allergy_groups: eater.allergy_groups ?? [],
      } : blank);
      setView('main');
      setQuery('');
    }
  }

  const pickBand = (b: AgeBand) => setDraft((d) => ({ ...d, age_band: b, portion: DEFAULT_PORTION[b] }));
  const stepPortion = (dir: 1 | -1) => setDraft((d) => ({
    ...d, portion: Math.min(PORTION_MAX, Math.max(PORTION_MIN, d.portion + dir * PORTION_STEP)),
  }));
  const toggle = <K extends 'allergens' | 'never_products' | 'allergy_groups'>(key: K, v: string) =>
    setDraft((d) => ({ ...d, [key]: d[key].includes(v) ? d[key].filter((x) => x !== v) : [...d[key], v] }));

  const allergenName = (key: string) => {
    const a = allergies?.allergens.find((x) => x.key === key);
    return a ? (locale === 'fr' ? a.name_fr : a.name_en) : key;
  };
  const productLabel = (id: string) => {
    const p = catalog?.index.get(id);
    return p ? productName(p, locale) : '';
  };
  const groupLabel = (key: string) => {
    const g = groups?.find((x) => x.key === key);
    return g ? groupName(g, locale) : key;
  };
  const excluded = [...draft.allergens.map(allergenName), ...draft.allergy_groups.map(groupLabel),
    ...draft.never_products.map(productLabel).filter(Boolean)];

  const save = async () => {
    setBusy(true);
    const row = { ...draft, name: draft.name.trim() };
    const { error } = eater
      ? await supabase.from('household_eaters').update(row).eq('id', eater.id)
      : await supabase.from('household_eaters').insert(row);
    setBusy(false);
    if (error) {
      toast(t('app.error'));
      return;
    }
    onClose();
  };
  const remove = async () => {
    if (!eater || !(await confirmSheet(t('eaters.removeQuestion', { name: eater.name }), { confirmLabel: t('app.delete') }))) return;
    const { error } = await supabase.from('household_eaters').delete().eq('id', eater.id);
    if (error) toast(t('app.error'));
    else onClose();
  };

  if (view === 'exclusions') {
    const results = searchProducts(catalog, query, { limit: 6 }).results.filter((p) => !draft.never_products.includes(p.id));
    // Groups first ("Cheese (all)"): an allergy, so their optional lines count too.
    const groupResults = searchGroups(groups ?? [], query).filter((g) => !draft.allergy_groups.includes(g.key));
    return (
      <Sheet open={open} onClose={onClose} label={t('eaters.noEat')} full>
        <SheetHead left={t('app.back')} onLeft={() => setView('main')}
          title={t('eaters.noEatOf', { name: draft.name.trim() || t('eaters.thisPerson') })} />
        <View style={{ gap: space(5) }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('ob.noEat.search')} label={t('ob.noEat.search')} />
          {query.trim() !== '' && results.length + groupResults.length > 0 && (
            <List>
              {groupResults.map((g) => (
                <ListRow key={g.key} title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
                  trailing={<Icon name="plus" size={20} />} onPress={() => { toggle('allergy_groups', g.key); setQuery(''); }} />
              ))}
              {results.map((p) => (
                <ListRow key={p.id} title={productName(p, locale)} trailing={<Icon name="plus" size={20} />}
                  onPress={() => { toggle('never_products', p.id); setQuery(''); }} />
              ))}
            </List>
          )}
          <StepGroup label={t('ob.noEat.allergies')}>
            <ChipRow>
              {allergensFor(region).map((key) => (
                <Chip key={key} pressed={draft.allergens.includes(key)} onPress={() => toggle('allergens', key)}>{allergenName(key)}</Chip>
              ))}
            </ChipRow>
          </StepGroup>
          {draft.never_products.length + draft.allergy_groups.length > 0 && (
            <StepGroup label={t('ob.noEat.also')}>
              <ChipRow>
                {draft.allergy_groups.map((k) => (
                  <Chip key={k} pressed onRemove={() => toggle('allergy_groups', k)} removeLabel={`${t('app.delete')} ${groupLabel(k)}`}>
                    {groupLabel(k)}
                  </Chip>
                ))}
                {draft.never_products.map((id) => (
                  <Chip key={id} pressed onRemove={() => toggle('never_products', id)} removeLabel={`${t('app.delete')} ${productLabel(id)}`}>
                    {productLabel(id)}
                  </Chip>
                ))}
              </ChipRow>
            </StepGroup>
          )}
          <Button block onPress={() => setView('main')}>{t('app.done')}</Button>
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} label={eater ? t('eaters.edit') : t('eaters.add')}>
      <SheetHead left={t('app.cancel')} onLeft={onClose} title={eater ? t('eaters.edit') : t('eaters.add')} />
      <View style={{ gap: space(5) }}>
        <Input value={draft.name} maxLength={40} autoComplete="off" accessibilityLabel={t('eaters.name')} style={type['title-s']}
          placeholder={t('eaters.namePlaceholder')} onChangeText={(name) => setDraft({ ...draft, name })} />
        <StepGroup label={t('eaters.age')}>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('eaters.age')} style={{ flexDirection: 'row', gap: space(2) }}>
            {AGE_BANDS.map((b) => {
              const on = draft.age_band === b;
              return (
                <Press key={b} onPress={() => pickBand(b)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={{
                    flex: 1, alignItems: 'center', gap: 2, paddingVertical: space(4), paddingHorizontal: space(2), borderRadius: radius.lg,
                    backgroundColor: on ? c['accent-soft'] : c.surface, boxShadow: on ? `inset 0 0 0 1.5px ${c.accent}` : shadow.card,
                  }}>
                  <T v="callout" weight="600" center color={on ? 'accent-strong' : 'ink'}>
                    {t(`eaters.bands.${b === '14+' ? 'adult' : b === '4-8' ? 'young' : 'older'}`)}
                  </T>
                  <T v="footnote" color="muted" center>{t('eaters.portionOf', { n: portionText(DEFAULT_PORTION[b]) })}</T>
                </Press>
              );
            })}
          </View>
        </StepGroup>
        <List>
          <ListRow key="portion" title={t('eaters.portion')} trailing={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <IconButton name="minus" filled size={18} label={`${t('eaters.portion')} −`}
                onPress={() => draft.portion > PORTION_MIN && stepPortion(-1)} />
              <T v="headline" style={{ minWidth: 28, textAlign: 'center' }}>{portionText(draft.portion)}</T>
              <IconButton name="plus" filled size={18} label={`${t('eaters.portion')} +`}
                onPress={() => draft.portion < PORTION_MAX && stepPortion(1)} />
            </View>
          )} />
          <ListRow key="noEat" title={t('eaters.noEat')} meta={excluded.length ? excluded.join(', ') : undefined} chevron
            onPress={() => setView('exclusions')} />
        </List>
        <Button block disabled={busy || !draft.name.trim()} onPress={() => void save()}>
          {eater ? t('app.save') : t('eaters.addButton')}
        </Button>
        {eater && <Button block variant="danger" onPress={() => void remove()}>{t('eaters.remove')}</Button>}
      </View>
    </Sheet>
  );
}
