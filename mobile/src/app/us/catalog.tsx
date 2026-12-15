// Us > Catalog, for catalogue admins (people in public.app_admins): the
// shared base items and the household's own, with their aisle and usual amount. Reached from Us and from the New
// catalog item sheet; nobody else sees it.
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { DEFAULT_AISLE_ORDER } from '@logic/groceries.ts';
import {
  forRegion, groceryUnitsFor, listedIn, packSizeColumns, PRODUCT_SELECT, ProductIndex, productName, regionRow, unitsFor, type Product,
} from '@logic/products.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { forgetSharedProducts } from '@shared/lib/products.ts';
import type { Aisle } from '@shared/lib/types.ts';
import { useRegion } from '@shared/lib/region.ts';
import { useAmount } from '@shared/lib/units.ts';
import { toggledIn } from '@shared/lib/sets.ts';
import {
  Button, Chip, ChipRow, Field, IconButton, Input, List, ListRow, Screen, SearchField, Section, Segmented, Sheet, SheetHeader, Spinner, T, toast,
} from '@/components/ui.tsx';
import { ErrorText } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

type Scope = 'base' | 'yours';
const SHOWN = 80;

export default function UsCatalog() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { household, isCatalogAdmin: isAdmin } = useSession();
  const { amount, unitLabel } = useAmount();
  const params = useLocalSearchParams<{ q?: string }>();
  const [scope, setScope] = useState<Scope>('base');
  const [query, setQuery] = useState(params.q ?? '');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const { data: products, reload } = useLive<Product[]>(isAdmin ? `catalog-admin:${household!.id}` : null, async () =>
    must(await supabase.from('products').select(PRODUCT_SELECT)
      .or(`household_id.is.null,household_id.eq.${household!.id}`)) as Product[]);
  // Pack sizes as the household's region has them (forRegion); edits are saved for that region.
  const region = household?.region ?? 'eu';

  // All of them A to Z; searching ranks matches the way every item search does.
  const scoped = useMemo(() => (products ?? []).map((p) => forRegion(p, region))
    .filter((p) => (scope === 'base' ? !p.household_id : !!p.household_id))
    .sort((a, b) => productName(a, locale).localeCompare(productName(b, locale), locale)), [products, scope, locale, region]);
  const index = useMemo(() => new ProductIndex(scoped), [scoped]);
  const list = query.trim() ? index.search(query, SHOWN) : scoped;

  if (!isAdmin) return <Redirect href="/us" />;

  return (
    <Screen back="/us" title={t('admin.title')}>
      <View style={{ gap: space(4), marginTop: space(6) }}>
        <Segmented<Scope> label={t('admin.title')} value={scope} onChange={setScope} options={[
          { value: 'base', label: t('admin.base') },
          { value: 'yours', label: t('admin.yours') },
        ]} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <View style={{ flex: 1 }}>
            <SearchField value={query} onChange={setQuery} placeholder={t('admin.search')} label={t('admin.search')} />
          </View>
          {scope === 'base' && (
            <IconButton name="plus" filled color={c['accent-text']} label={t('admin.newItem')} onPress={() => setEditing('new')} />
          )}
        </View>

        {!products ? <Spinner /> : list.length === 0 ? <T color="muted" center>{t('admin.noResults')}</T> : (
          <>
            <List>
              {list.slice(0, SHOWN).map((p) => (
                <ListRow key={p.id} title={productName(p, locale)} chevron onPress={() => setEditing(p)}
                  meta={`${t(`groceries.aisles.${p.default_aisle}`)}${p.default_unit
                    ? ` · ${amount(p.default_qty ?? null, p.default_unit) || `– ${unitLabel(p.default_unit)}`}` : ''}`} />
              ))}
            </List>
            {list.length > SHOWN && <T v="footnote" color="muted" center>{tn('admin.more', list.length - SHOWN)}</T>}
          </>
        )}
      </View>

      <ProductEditor product={editing} onClose={() => setEditing(null)} onSaved={() => {
        setEditing(null);
        forgetSharedProducts();
        toast(t('admin.saved'));
        void reload();
      }} />
    </Screen>
  );
}

const parseQty = (s: string): number | null => {
  const n = Number(s.replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

function ProductEditor({ product, onClose, onSaved }: {
  product: Product | 'new' | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const { unitLabel } = useAmount();
  const region = useRegion();
  const isNew = product === 'new';
  const p = product && product !== 'new' ? product : null;
  const [nameFr, setNameFr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [aliases, setAliases] = useState('');
  const [aisle, setAisle] = useState<Aisle>('other');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [units, setUnits] = useState<string[]>([]);
  const [listed, setListed] = useState(true);
  const [customUnit, setCustomUnit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNameFr(p?.name_fr ?? '');
    setNameEn(p?.name_en ?? '');
    setAliases(p?.aliases.join(', ') ?? '');
    setAisle(p?.default_aisle ?? 'other');
    setQty(p?.default_qty != null ? String(p.default_qty) : '');
    setUnit(p?.default_unit ?? null);
    setUnits(p ? unitsFor(p) : []);
    setListed(p ? listedIn(p, region) : true);
    setCustomUnit('');
    setError(null);
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps

  const choices = [...new Set([...groceryUnitsFor(region), ...units, ...(unit ? [unit] : [])])];
  const toggleUnit = (u: string) => setUnits((us) => toggledIn(us, u));
  const addCustom = () => {
    const u = customUnit.trim().toLowerCase();
    if (!u) return;
    setUnits((us) => (us.includes(u) ? us : [...us, u]));
    setUnit((cur) => cur ?? u);
    setCustomUnit('');
  };

  const save = async () => {
    if (!nameFr.trim()) {
      setError(t('admin.nameRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    const suggested = unit ? [unit, ...units.filter((u) => u !== unit)] : units;
    const sizes = packSizeColumns(p, region, { default_qty: parseQty(qty), default_unit: unit, suggested_units: suggested });
    const row = {
      name_fr: nameFr.trim(),
      name_en: nameEn.trim() || null,
      aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean),
      default_aisle: aisle,
      ...sizes.product,
    };
    const saved = isNew
      ? await supabase.from('products').insert(row).select('id').single()
      : await supabase.from('products').update(row).eq('id', p!.id).select('id').single();
    let e = saved.error;
    // The shared catalogue: the region's own pack size, or whether it's sold there.
    const shared = !p?.household_id;
    const own = sizes.region ?? (p ? regionRow(p, region) : undefined);
    if (!e && shared && (own || !listed)) {
      const regional = {
        region, default_unit: own?.default_unit ?? null, default_qty: own?.default_qty ?? null,
        suggested_units: own?.suggested_units ?? [], listed,
      };
      ({ error: e } = await supabase.from('product_regions').upsert({ ...regional, product_id: saved.data!.id }));
    }
    setSaving(false);
    if (e) {
      setError(e.message);
      return;
    }
    onSaved();
  };

  const title = isNew ? t('admin.newItem') : t('admin.editItem');
  return (
    <Sheet open={!!product} onClose={onClose} label={title}>
      <SheetHeader title={title} />
      <View style={{ gap: space(5) }}>
        <Field label={t('admin.nameFr')}>
          <Input value={nameFr} onChangeText={setNameFr} accessibilityLabel={t('admin.nameFr')} />
        </Field>
        <Field label={t('admin.nameEn')}>
          <Input value={nameEn} onChangeText={setNameEn} accessibilityLabel={t('admin.nameEn')} />
        </Field>
        <Field label={t('admin.aliases')} hint={t('admin.aliasesHint')}>
          <Input value={aliases} onChangeText={setAliases} accessibilityLabel={t('admin.aliases')} />
        </Field>
      </View>

      <Section label={t('admin.aisle')}>
        <ChipRow>
          {DEFAULT_AISLE_ORDER.map((a) => (
            <Chip key={a} pressed={a === aisle} onPress={() => setAisle(a)}>{t(`groceries.aisles.${a}`)}</Chip>
          ))}
        </ChipRow>
      </Section>

      <Section label={t('admin.defaultUnit')}>
        <ChipRow>
          {choices.map((u) => (
            <Chip key={u} pressed={u === unit} onPress={() => setUnit(u === unit ? null : u)}>{unitLabel(u)}</Chip>
          ))}
        </ChipRow>
        <View style={{ marginTop: space(5) }}>
          <Field label={t('admin.defaultQty')} hint={t('admin.defaultQtyHint')}>
            <Input value={qty} onChangeText={setQty} keyboardType="decimal-pad" accessibilityLabel={t('admin.defaultQty')} />
          </Field>
        </View>
      </Section>

      <Section label={t('admin.units')}>
        <ChipRow>
          {choices.map((u) => (
            <Chip key={u} pressed={units.includes(u) || u === unit} onPress={() => { if (u !== unit) toggleUnit(u); }}>{unitLabel(u)}</Chip>
          ))}
        </ChipRow>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(4) }}>
          <Input value={customUnit} onChangeText={setCustomUnit} placeholder={t('groceries.customUnitPlaceholder')}
            accessibilityLabel={t('groceries.customUnit')} autoCapitalize="none" autoCorrect={false}
            returnKeyType="done" submitBehavior="submit" onSubmitEditing={addCustom} style={{ flex: 1 }} />
          <IconButton name="plus" filled color={customUnit.trim() ? c['accent-text'] : c.faint} label={t('groceries.customUnit')} onPress={addCustom} />
        </View>
      </Section>

      {!p?.household_id && (
        <Section label={t('admin.listed')}>
          <ChipRow>
            <Chip pressed={listed} onPress={() => setListed(true)}>{t('admin.listedYes')}</Chip>
            <Chip pressed={!listed} onPress={() => setListed(false)}>{t('admin.listedNo')}</Chip>
          </ChipRow>
        </Section>
      )}

      <View style={{ gap: space(2), marginTop: space(7) }}>
        {error && <ErrorText>{error}</ErrorText>}
        <Button block disabled={saving} onPress={() => void save()}>{t('app.save')}</Button>
        <Button block variant="text" onPress={onClose}>{t('app.cancel')}</Button>
      </View>
    </Sheet>
  );
}
