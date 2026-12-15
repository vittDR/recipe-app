// Us > Household settings (the web app's screens/Settings.tsx): the members,
// who else eats, the kitchen (equipment, always at home), the groceries'
// aisle order, the usual week, the household's name and time zone, and leaving.
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { APPLIANCES } from '@logic/facets.ts';
import { storeKey } from '@logic/groceries.ts';
import { productName, type Product } from '@logic/products.ts';
import { REGIONS, type Region } from '@logic/region.ts';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { APPLIANCE_LABEL } from '@web/lib/equipment.ts';
import { searchProducts, useGroceryCatalog } from '@web/lib/products.ts';
import type { Aisle, Store } from '@web/lib/types.ts';
import {
  Button, Chip, confirmSheet, Field, Icon, IconButton, Input, List, ListRow, Screen, SearchField, Section, Segmented, Sheet, SheetHeader, Spinner, T,
} from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { EaterList } from '@/features/us/EaterList.tsx';
import { MemberList } from '@/features/us/Members.tsx';
import { space, useTheme } from '@/theme/index.tsx';

/** A row of the "Aisles and stores" order: an aisle or a store. */
type ListSection = { kind: 'aisle'; aisle: Aisle } | { kind: 'store'; store: Store };
const sectionKey = (s: ListSection) => (s.kind === 'aisle' ? s.aisle : storeKey(s.store.id));

interface SettingsData {
  sections: ListSection[];
  staples: string[];
}

/** Every time zone the phone knows, when it can list them. */
function timeZones(current: string): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    const all = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : [];
    return all.includes(current) ? all : [current, ...all];
  } catch {
    return [current];
  }
}

export default function UsHousehold() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { household, refresh } = useSession();
  const router = useRouter();
  const save = useSave();
  const hid = household!.id;
  const [name, setName] = useState(household!.name);
  const [newStore, setNewStore] = useState('');
  const [stapleQuery, setStapleQuery] = useState('');
  const [zoneQuery, setZoneQuery] = useState('');
  const [open, setOpen] = useState<'staples' | 'aisles' | 'timezone' | null>(null);
  const { data: catalog } = useGroceryCatalog(hid);

  const { data, reload } = useLive<SettingsData>(`settings:${hid}`, async () => {
    const [aisles, stores, staples] = await Promise.all([
      supabase.from('household_aisle_order').select('aisle, position').eq('household_id', hid),
      supabase.from('household_stores').select('id, name, position').eq('household_id', hid),
      supabase.from('household_staples').select('product_id').eq('household_id', hid),
    ]);
    return {
      sections: [
        ...(must(aisles) as { aisle: Aisle; position: number }[]).map((x) => ({ s: { kind: 'aisle', aisle: x.aisle } as ListSection, position: x.position })),
        ...(must(stores) as Store[]).map((x) => ({ s: { kind: 'store', store: x } as ListSection, position: x.position })),
      ].sort((x, y) => x.position - y.position).map((x) => x.s),
      staples: (must(staples) as { product_id: string }[]).map((x) => x.product_id),
    };
  });
  const sections = data?.sections ?? [];

  const update = async (fields: Record<string, string>) => {
    if (await save(supabase.from('households').update(fields).eq('id', hid), t('app.saved'))) await refresh();
  };

  const move = async (i: number, dir: -1 | 1) => {
    const next = [...sections];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    // Aisles and stores share one position space.
    const placed = next.map((s, position) => ({ s, position }));
    await Promise.all([
      save(supabase.from('household_aisle_order').upsert(placed.flatMap(({ s, position }) =>
        s.kind === 'aisle' ? [{ household_id: hid, aisle: s.aisle, position }] : []))),
      ...placed.flatMap(({ s, position }) => s.kind === 'store' && s.store.position !== position
        ? [save(supabase.from('household_stores').update({ position }).eq('id', s.store.id))] : []),
    ]);
    await reload();
  };

  const addStore = async () => {
    const store = newStore.trim();
    if (!store) return;
    setNewStore('');
    await save(supabase.rpc('add_store', { p_name: store }));
    await reload();
  };

  const removeStore = async (store: Store) => {
    if (!(await confirmSheet(t('settings.removeStoreConfirm', { name: store.name }), { confirmLabel: t('app.delete') }))) return;
    await save(supabase.from('household_stores').delete().eq('id', store.id));
    await reload();
  };

  const sectionName = (s: ListSection) => (s.kind === 'aisle' ? t(`groceries.aisles.${s.aisle}`) : s.store.name);

  // Staples are catalogue items, matched on recipe lines' items.
  const staples = (data?.staples ?? [])
    .map((id) => catalog?.index.get(id))
    .filter((p): p is Product => !!p)
    .map((p) => ({ id: p.id, label: productName(p, locale) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const haveStaple = new Set(data?.staples ?? []);
  const stapleResults = searchProducts(catalog, stapleQuery, { limit: 5 }).results.filter((p) => !haveStaple.has(p.id));

  const addStaple = async (p: Product) => {
    setStapleQuery('');
    await save(supabase.from('household_staples').upsert({ household_id: hid, product_id: p.id }));
    await reload();
  };

  const removeStaple = async (id: string) => {
    await save(supabase.from('household_staples').delete().eq('household_id', hid).eq('product_id', id));
    await reload();
  };

  const leave = async () => {
    if (!(await confirmSheet(t('settings.leaveConfirm'), { confirmLabel: t('settings.leave') }))) return;
    if (!(await save(supabase.rpc('leave_household')))) return;
    await refresh();
    router.replace('/onboarding/household');
  };

  const saveName = () => {
    const v = name.trim();
    if (v && v !== household!.name) void update({ name: v });
  };

  const equipmentMeta = household?.equipment
    ? (household.equipment.length
      ? APPLIANCES.filter((a) => household.equipment!.includes(a)).map((a) => t(`ob.equipment.items.${APPLIANCE_LABEL[a]}`)).join(', ')
      : t('us.equipmentNone'))
    : t('us.equipmentAll');

  const zones = open === 'timezone'
    ? timeZones(household!.timezone).filter((z) => z.toLowerCase().includes(zoneQuery.trim().toLowerCase().replace(/ /g, '_'))).slice(0, 60)
    : [];

  return (
    <Screen back="/us">
      <T v="label" color="muted" style={{ marginTop: space(4) }}>{t('settings.overline')}</T>
      <T v="title-m" accessibilityRole="header" style={{ marginTop: space(1) }}>{household!.name}</T>

      <Section label={t('settings.members')}>
        <MemberList />
      </Section>

      <Section label={t('eaters.alsoEat')}>
        <EaterList />
      </Section>

      {/* The kitchen belongs to the household, not to one person (it was under Preferences). */}
      <Section label={t('settings.kitchen')}>
        <List>
          <ListRow key="equipment" href="/us/equipment" tile="sage" icon={<Icon name="pot" size={18} color={c['sage-strong']} />}
            title={t('us.equipment')} meta={equipmentMeta} />
          <ListRow key="staples" tile="sage" icon={<Icon name="home" size={18} color={c['sage-strong']} />} title={t('settings.staplesRow')}
            value={tn('settings.items', staples.length)} chevron onPress={() => setOpen('staples')} />
        </List>
      </Section>

      <Section label={t('settings.groceries')}>
        <List>
          <ListRow key="aisles" tile="sage" icon={<Icon name="basket" size={18} color={c['sage-strong']} />} title={t('settings.aisleOrder')}
            value={sections.length || undefined} chevron onPress={() => setOpen('aisles')} />
        </List>
      </Section>

      <Section label={t('settings.programme')}>
        <List>
          <ListRow key="plan" href="/us/plan" tile="accent" icon={<Icon name="calendar" size={18} color={c['accent-text']} />} title={t('plan.title')} />
        </List>
      </Section>

      <Section label={t('settings.household')}>
        <View style={{ gap: space(5) }}>
          <Field label={t('settings.name')}>
            <Input value={name} maxLength={60} onChangeText={setName} accessibilityLabel={t('settings.name')}
              returnKeyType="done" onEndEditing={saveName} />
          </Field>
          <Field label={t('settings.timezone')}>
            <List>
              <ListRow key="tz" title={household!.timezone.replace(/_/g, ' ')} chevron onPress={() => { setZoneQuery(''); setOpen('timezone'); }} />
            </List>
          </Field>
          {/* Measures (cups and °F in the US), allergens first, pack sizes: logic/region.ts. */}
          <Field label={t('settings.region')} hint={t('settings.regionHint')}>
            <Segmented<Region> label={t('settings.region')} value={household!.region ?? 'eu'}
              onChange={(r) => { if (r !== (household!.region ?? 'eu')) void update({ region: r }); }}
              options={REGIONS.map((r) => ({ value: r, label: t(`settings.regions.${r}`) }))} />
          </Field>
        </View>
      </Section>

      <Button block variant="danger" onPress={() => void leave()} style={{ marginTop: space(9) }}>{t('settings.leave')}</Button>

      <Sheet open={open === 'staples'} onClose={() => setOpen(null)} label={t('settings.staplesRow')} full>
        <SheetHeader title={t('settings.staplesRow')} subtitle={t('settings.staplesHint')}
          action={<Button small variant="text" onPress={() => setOpen(null)}>{t('app.done')}</Button>} />
        <View style={{ gap: space(4) }}>
          <List>
            <ListRow key="pantry" title={t('settings.staplesByGroup')} chevron
              onPress={() => { setOpen(null); router.push('/us/pantry'); }} />
          </List>
          <SearchField value={stapleQuery} onChange={setStapleQuery} placeholder={t('tastes.addPlaceholder')} label={t('settings.staples')}
            onEnter={() => stapleResults[0] && void addStaple(stapleResults[0])} />
          {stapleQuery.trim() !== '' && stapleResults.length > 0 && (
            <List>
              {stapleResults.map((p) => (
                <ListRow key={p.id} title={productName(p, locale)} trailing={<Icon name="plus" size={20} />} onPress={() => void addStaple(p)} />
              ))}
            </List>
          )}
          <ChipRow>
            {staples.map((x) => (
              <Chip key={x.id} onRemove={() => void removeStaple(x.id)} removeLabel={`${t('app.delete')} ${x.label}`}>{x.label}</Chip>
            ))}
          </ChipRow>
        </View>
      </Sheet>

      <Sheet open={open === 'aisles'} onClose={() => setOpen(null)} label={t('settings.aisleOrder')}>
        <SheetHeader title={t('settings.aisleOrder')} subtitle={t('settings.aisleOrderHint')}
          action={<Button small variant="text" onPress={() => setOpen(null)}>{t('app.done')}</Button>} />
        {!data ? <Spinner /> : (
          <List>
            {sections.map((x, i) => (
              <ListRow key={sectionKey(x)}
                // Aisles keep the icon column empty, so their names line up with the stores'.
                icon={x.kind === 'store' ? <Icon name="basket" size={18} /> : <View style={{ width: 18 }} />}
                title={sectionName(x)}
                trailing={(
                  <View style={{ flexDirection: 'row' }}>
                    {x.kind === 'store' && (
                      <IconButton name="trash" size={18} label={`${t('app.delete')} ${x.store.name}`} onPress={() => void removeStore(x.store)} />
                    )}
                    <View style={{ opacity: i === 0 ? 0.3 : 1 }}>
                      <IconButton name="up" size={18} label={`${t('settings.moveUp')} ${sectionName(x)}`} onPress={() => void move(i, -1)} />
                    </View>
                    <View style={{ opacity: i === sections.length - 1 ? 0.3 : 1 }}>
                      <IconButton name="down" size={18} label={`${t('settings.moveDown')} ${sectionName(x)}`} onPress={() => void move(i, 1)} />
                    </View>
                  </View>
                )} />
            ))}
          </List>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(5) }}>
          <Input value={newStore} maxLength={40} placeholder={t('settings.storeNamePlaceholder')} onChangeText={setNewStore}
            accessibilityLabel={t('settings.addStore')} returnKeyType="done" onSubmitEditing={() => void addStore()} style={{ flex: 1 }} />
          <Button small variant="secondary" disabled={!newStore.trim()} onPress={() => void addStore()} style={{ minHeight: 50 }}>
            {t('settings.addStore')}
          </Button>
        </View>
      </Sheet>

      <Sheet open={open === 'timezone'} onClose={() => setOpen(null)} label={t('settings.timezone')} full>
        <SheetHeader title={t('settings.timezone')} action={<Button small variant="text" onPress={() => setOpen(null)}>{t('app.done')}</Button>} />
        <View style={{ gap: space(4) }}>
          <SearchField value={zoneQuery} onChange={setZoneQuery} placeholder={t('settings.timezone')} label={t('settings.timezone')} />
          <List>
            {zones.map((z) => (
              <ListRow key={z} title={z.replace(/_/g, ' ')}
                trailing={z === household!.timezone ? <Icon name="check" size={18} color={c.accent} /> : undefined}
                onPress={() => { setOpen(null); if (z !== household!.timezone) void update({ timezone: z }); }} />
            ))}
          </List>
        </View>
      </Sheet>
    </Screen>
  );
}
