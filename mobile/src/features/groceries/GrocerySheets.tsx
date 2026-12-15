// The Groceries tab's sheets, as on the web (web/src/components/GrocerySheets.tsx):
// an item on the list, a new catalogue item, and the household's usuals.

import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { DEFAULT_AISLE_ORDER, storeKey } from '@logic/groceries.ts';
import { ProductIndex, productName, sectionOf, suggestAisle, unitsFor, type Product } from '@logic/products.ts';
import { dueAgain, usuals, type Purchase, type Usual } from '@logic/usuals.ts';
import { useI18n } from '@platform/i18n';
import { must, supabase } from '@platform/supabase';
import type { GroceryCatalog } from '@web/lib/products.ts';
import type { Aisle, GroceryRow } from '@web/lib/types.ts';
import { useAsync } from '@web/lib/useAsync.ts';
import { Button, Card, Chip, Field, Input, List, ListRow, SearchField, Section, Sheet, SheetHeader, T, Tag } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';
import { AmountControl, type Amount } from './GroceryControls.tsx';
import { useRegion } from '@web/lib/region.ts';

/** Section title: a store's name or the translated aisle. */
export function useSectionTitle(catalog: GroceryCatalog | null) {
  const { t } = useI18n();
  return (key: string) =>
    key.startsWith('store:')
      ? catalog?.stores.find((s) => storeKey(s.id) === key)?.name ?? ''
      : t(`groceries.aisles.${key as Aisle}`);
}

/** Where a product sits for this household: its store's section, else its aisle. */
export function sectionKeyOf(catalog: GroceryCatalog | null, p: Product): string {
  const s = sectionOf(p, catalog?.prefs.get(p.id));
  return s.store_id && catalog?.sectionOrder.includes(storeKey(s.store_id)) ? storeKey(s.store_id) : s.aisle;
}

/** A list row with its display name. */
export type ListItem = GroceryRow & { display: string };

function Chips({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{children}</View>;
}

/** Tap on a list item: its amount, where it goes, remove it. */
export function ItemSheet({
  item,
  catalog,
  onClose,
  onChange,
  onRemove,
  onMoved,
}: {
  item: ListItem | null;
  catalog: GroceryCatalog | null;
  onClose: () => void;
  onChange: (item: ListItem, a: Amount) => void;
  onRemove: (item: ListItem) => void;
  onMoved: () => void;
}) {
  const region = useRegion();
  const { t } = useI18n();
  const title = useSectionTitle(catalog);
  const product = item?.product_id ? catalog?.index.get(item.product_id) : undefined;
  // The section just picked shows at once, until the item reloads in its new place.
  const saved = item?.store_id ? storeKey(item.store_id) : item?.aisle;
  const [picked, setPicked] = useState<{ from: string; key: string } | null>(null);
  const at = `${item?.id}:${saved}`;
  const current = picked?.from === at ? picked.key : saved;
  const sections = catalog?.sectionOrder ?? [];

  const move = async (key: string) => {
    if (!item || key === current) return;
    setPicked({ from: at, key });
    const store = key.startsWith('store:') ? key.slice('store:'.length) : null;
    const aisle = store ? null : (key as Aisle);
    const { error } = product
      ? await supabase.rpc('set_product_section', { p_product: product.id, p_aisle: aisle, p_store: store })
      : await supabase.from('grocery_items').update({ store_id: store, ...(aisle ? { aisle } : {}) }).eq('id', item.id);
    if (error) setPicked(null);
    onMoved();
  };

  return (
    <Sheet open={!!item} onClose={onClose} label={item?.display ?? ''}>
      {item && (
        <>
          <SheetHeader title={item.display} subtitle={product?.household_id ? t('groceries.yourItem') : undefined} />
          <View style={{ flexDirection: 'row' }}>
            <AmountControl name={item.display} amount={{ quantity: item.quantity, unit: item.unit }}
              units={product ? unitsFor(product) : unitsFor({ default_aisle: item.aisle }, region)}
              onAdd={() => undefined} onChange={(a) => onChange(item, a)}
              onRemove={() => { onRemove(item); onClose(); }} />
          </View>

          <Section label={t('groceries.section')}>
            <Chips>
              {sections.map((key) => (
                <Chip key={key} pressed={key === current} onPress={() => void move(key)}>{title(key)}</Chip>
              ))}
            </Chips>
          </Section>

          <Button block variant="danger" style={{ marginTop: space(8) }} onPress={() => { onRemove(item); onClose(); }}>
            {t('groceries.removeItem')}
          </Button>
        </>
      )}
    </Sheet>
  );
}

const CREATE_UNITS = ['piece', 'g', 'kg', 'ml', 'l', 'pack', 'jar', 'bottle'];

/** "New catalog item": name, aisle (guessed from the name), usual unit; catalogue admins can open the catalogue from here. */
export function CreateItemSheet({
  name: initialName,
  catalog,
  isAdmin,
  onClose,
  onCreate,
  onUseExisting,
  createLabel,
}: {
  /** Null: closed. */
  name: string | null;
  catalog: GroceryCatalog | null;
  /** Shows "Edit the catalog" (to Us > Catalog). */
  isAdmin: boolean;
  onClose: () => void;
  onCreate: (item: { name: string; section: string; unit: string | null }) => void;
  onUseExisting: (p: Product) => void;
  /** The create button; "Create and add to list" by default. */
  createLabel?: string;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const title = useSectionTitle(catalog);
  const [name, setName] = useState('');
  const [section, setSection] = useState<string>('other');
  const [touched, setTouched] = useState(false);
  const [unit, setUnit] = useState<string | null>('piece');

  const guess = catalog && name.trim() ? suggestAisle(catalog.index, name) : null;
  useEffect(() => {
    if (initialName === null) return;
    setName(initialName);
    setTouched(false);
    setUnit('piece');
  }, [initialName]);
  useEffect(() => {
    if (!touched) setSection(guess ?? 'other');
  }, [guess, touched]);

  const existing = catalog && name.trim() ? catalog.index.find(name) : undefined;
  const sections = [...DEFAULT_AISLE_ORDER.filter((a) => a !== 'other'),
    ...(catalog?.stores.map((s) => storeKey(s.id)) ?? []), 'other'];

  return (
    <Sheet open={initialName !== null} onClose={onClose} label={t('groceries.newItemTitle')}>
      <SheetHeader title={t('groceries.newItemTitle')} />
      <Field label={t('groceries.name')}>
        <Input value={name} onChangeText={setName} accessibilityLabel={t('groceries.name')} />
      </Field>
      {existing && (
        <Card tone="accent" style={{ marginTop: space(4), gap: space(3) }}>
          <T v="callout">{t('groceries.alreadyInCatalog', { name: productName(existing, locale) })}</T>
          <Button small variant="secondary" onPress={() => onUseExisting(existing)}>
            {t('groceries.useExisting', { name: productName(existing, locale) })}
          </Button>
        </Card>
      )}

      <Section label={t('groceries.section')}>
        <Chips>
          {sections.map((key) => (
            <Chip key={key} pressed={key === section} onPress={() => { setTouched(true); setSection(key); }}>{title(key)}</Chip>
          ))}
        </Chips>
        {guess && section === guess && (
          <T v="footnote" color="muted" style={{ marginTop: space(3) }}>{title(guess)} · {t('groceries.suggestedAisle')}</T>
        )}
      </Section>

      <Section label={t('groceries.usualUnit')}>
        <Chips>
          {CREATE_UNITS.map((u) => (
            <Chip key={u} pressed={u === unit} onPress={() => setUnit(u === unit ? null : u)}>{t(`groceries.units.${u as 'piece'}`)}</Chip>
          ))}
        </Chips>
      </Section>

      <T v="footnote" color="muted" style={{ marginTop: space(6) }}>{t('groceries.createHelp')}</T>
      <View style={{ gap: space(2), marginTop: space(4) }}>
        <Button block disabled={!name.trim() || !!existing} onPress={() => onCreate({ name: name.trim(), section, unit })}>
          {createLabel ?? t('groceries.createAndAdd')}
        </Button>
        <Button block variant="text" onPress={onClose}>{t('app.cancel')}</Button>
        {isAdmin && (
          <Button block small variant="text" icon="pencil"
            onPress={() => { onClose(); router.push({ pathname: '/us/catalog', params: { q: name.trim() } }); }}>
            {t('groceries.editCatalog')}
          </Button>
        )}
      </View>
    </Sheet>
  );
}

type UsualsFilter = 'due' | 'all' | string;
const NO_PURCHASES: Purchase[] = [];

/** "Your usuals": what the household buys, with + / module to add it. */
export function UsualsSheet({
  open,
  onClose,
  householdId,
  catalog,
  onListByProduct,
  onAdd,
  onChange,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  householdId: string;
  catalog: GroceryCatalog | null;
  /** Unchecked list rows by product. */
  onListByProduct: Map<string, ListItem>;
  onAdd: (p: Product, amount: Amount | null) => void;
  onChange: (item: ListItem, a: Amount) => void;
  onRemove: (item: ListItem) => void;
}) {
  const { t, tn, locale } = useI18n();
  const title = useSectionTitle(catalog);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<UsualsFilter | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter(null);
  }, [open]);
  // A year of purchases, loaded each time the sheet opens (none if that fails).
  const loaded = useAsync<Purchase[]>(open ? async () => {
    const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const rows = must(await supabase.from('grocery_items').select('product_id, quantity, unit, cleared_at')
      .eq('household_id', householdId).not('checked_at', 'is', null).not('product_id', 'is', null)
      .gte('cleared_at', since)) as { product_id: string; quantity: number | null; unit: string | null; cleared_at: string }[];
    return rows.map((r) => ({ product_id: r.product_id, quantity: r.quantity, unit: r.unit, bought_at: r.cleared_at }));
  } : null, [open, householdId]);
  const purchases = loaded.data ?? (loaded.error ? NO_PURCHASES : null);

  const all = useMemo(() => {
    if (!purchases || !catalog) return [];
    return usuals(purchases)
      .map((u) => ({ usual: u, product: catalog.index.get(u.product_id) }))
      .filter((x): x is { usual: Usual; product: Product } => !!x.product);
  }, [purchases, catalog]);
  const due = useMemo(() => {
    const ids = new Set(dueAgain(all.map((x) => x.usual), new Set(onListByProduct.keys())).map((u) => u.product_id));
    return all.filter((x) => ids.has(x.product.id))
      .sort((a, b) => (b.usual.days_since - (b.usual.gap_days ?? 0)) - (a.usual.days_since - (a.usual.gap_days ?? 0)));
    // Due is worked out when the sheet opens: adding one doesn't make it jump away.
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const sectionKeys = useMemo(() => {
    const keys = new Set(all.map((x) => sectionKeyOf(catalog, x.product)));
    return (catalog?.sectionOrder ?? DEFAULT_AISLE_ORDER).filter((k) => keys.has(k));
  }, [all, catalog]);

  const current: UsualsFilter = filter ?? (due.length ? 'due' : 'all');
  // Matched like every item search, within the usuals.
  const index = useMemo(() => new ProductIndex(all.map((x) => x.product)), [all]);
  const matches = query.trim() ? new Set(index.search(query, all.length).map((p) => p.id)) : null;
  const shown = (current === 'due' ? due : current === 'all' ? all : all.filter((x) => sectionKeyOf(catalog, x.product) === current))
    .filter((x) => !matches || matches.has(x.product.id));

  return (
    <Sheet open={open} onClose={onClose} label={t('groceries.usuals')} full>
      <SheetHeader title={t('groceries.usuals')} action={<Button small variant="text" onPress={onClose}>{t('app.done')}</Button>} />
      {purchases && all.length === 0 ? (
        <T color="muted" center style={{ marginTop: space(9) }}>{t('groceries.usualsEmpty')}</T>
      ) : (
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t('groceries.usualsSearch')} label={t('groceries.usualsSearch')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginVertical: space(5) }}>
            {due.length > 0 && (
              <Chip pressed={current === 'due'} onPress={() => setFilter('due')}>{t('groceries.dueAgain', { n: due.length })}</Chip>
            )}
            <Chip pressed={current === 'all'} onPress={() => setFilter('all')}>{t('groceries.all')}</Chip>
            {sectionKeys.map((k) => <Chip key={k} pressed={current === k} onPress={() => setFilter(k)}>{title(k)}</Chip>)}
          </View>
          {shown.length === 0 ? <T v="footnote" color="muted" center>{t('groceries.usualsNoMatch')}</T> : (
            <List>
              {shown.map(({ usual, product }) => {
                const name = productName(product, locale);
                const row = onListByProduct.get(product.id);
                return (
                  <ListRow key={product.id} title={name}
                    meta={current === 'due' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(1) }}>
                        {usual.frequency && <Tag>{t(`groceries.frequency.${usual.frequency}`)}</Tag>}
                        <T v="footnote" color="muted">
                          {usual.days_since === 0 ? t('groceries.lastBoughtToday') : tn('groceries.lastBought', usual.days_since)}
                        </T>
                      </View>
                    ) : title(sectionKeyOf(catalog, product))}
                    trailing={(
                      <AmountControl name={name} amount={row ? { quantity: row.quantity, unit: row.unit } : null}
                        units={unitsFor(product)}
                        onAdd={() => onAdd(product, usual.quantity !== null || usual.unit ? { quantity: usual.quantity, unit: usual.unit } : null)}
                        onChange={(a) => row && onChange(row, a)} onRemove={() => row && onRemove(row)} />
                    )} />
                );
              })}
            </List>
          )}
        </>
      )}
    </Sheet>
  );
}
