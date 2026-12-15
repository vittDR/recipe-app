// Recipe ingredients when adding a recipe. The line logic (draftFromLine,
// lineText, RECIPE_LINE_UNITS) is shared in @shared/lib/draftIngredient.ts.
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { parseIngredientLine } from '@logic/ingredients.ts';
import { productName, unitsFor, type Product } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { lineText, newDraftKey, recipeLineUnitsFor, type DraftIngredient } from '@shared/lib/draftIngredient.ts';
import { searchProducts, type GroceryCatalog } from '@shared/lib/products.ts';
import { useAmount } from '@shared/lib/units.ts';
import { AmountControl, AmountSheet, Highlight, type Amount } from '@/features/groceries/GroceryControls.tsx';
import { ProductPicker } from '@/features/groceries/ProductPicker.tsx';
import {
  Button, Chip, ChipRow, CreateRow, Field, Input, List, ListRow, Press, SearchField, Section, Sheet, SheetHeader, T,
} from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

/**
 * Recipe ingredients, added exactly like on the groceries list: search the
 * catalogue, + adds the item and becomes its amount (quantity, unit, remove),
 * and "Create" adds something the catalogue doesn't have.
 */
export function IngredientEditor({
  items,
  onChange,
  catalog,
}: {
  items: DraftIngredient[];
  onChange: (items: DraftIngredient[]) => void;
  catalog: GroceryCatalog | null;
}) {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const [draft, setDraft] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [amountKey, setAmountKey] = useState<string | null>(null);
  const open = items.find((i) => i.key === openKey) ?? null;
  const amountItem = items.find((i) => i.key === amountKey) ?? null;
  const { recipeAmount, system } = useAmount();
  const lineUnits = recipeLineUnitsFor(system);
  const toCheck = items.filter((i) => i.match === 'close' || i.suggestion_id).length;

  // Each line read once per change of the lines, not on every use below.
  const lines = useMemo(() => new Map(items.map((i) => [i.key, parseIngredientLine(i.text)])), [items]);
  const lineParse = (i: DraftIngredient) => lines.get(i.key) ?? parseIngredientLine(i.text);
  const productOf = (i: DraftIngredient) => (i.product_id ? catalog?.index.get(i.product_id) : undefined);
  const titleOf = (i: DraftIngredient) => {
    const p = productOf(i);
    return p ? productName(p, locale) : productName({ name_fr: lineParse(i).name || i.text, name_en: null });
  };
  const amountOf = (i: DraftIngredient): Amount => {
    const p = lineParse(i);
    return { quantity: p.quantity, unit: p.quantity === null ? null : p.unit };
  };
  const suggestionName = (i: DraftIngredient) => {
    const p = i.suggestion_id ? catalog?.index.get(i.suggestion_id) : undefined;
    return p ? productName(p, locale) : null;
  };
  const metaOf = (i: DraftIngredient) =>
    i.match === 'close' ? t('ingredients.check')
      : i.match === 'new' ? (suggestionName(i) ? t('ingredients.maybe', { name: suggestionName(i)! }) : t('ingredients.newItem'))
        : i.guessed ? t('recipe.guessed') : '';

  const update = (key: string, patch: Partial<DraftIngredient>) =>
    onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const setAmount = (i: DraftIngredient, a: Amount) =>
    update(i.key, { text: lineText(a.quantity, a.unit, lineParse(i).name || titleOf(i)), guessed: false });
  const remove = (key: string) => onChange(items.filter((i) => i.key !== key));

  const parsed = useMemo(() => parseIngredientLine(draft), [draft]);
  const { results, exact } = useMemo(() => searchProducts(catalog, parsed.name, { limit: 6 }), [catalog, parsed.name]);
  const add = (product: Product | null) => {
    const name = product ? productName(product, locale).toLowerCase() : parsed.name;
    setDraft('');
    onChange([...items, {
      key: newDraftKey(), text: lineText(parsed.quantity, parsed.unit, name), guessed: false,
      product_id: product?.id ?? null, match: product ? 'chosen' : 'new',
    }]);
  };
  const lineOf = (p: Product) => items.find((i) => i.product_id === p.id);

  return (
    <View style={{ gap: space(4) }}>
      {/* Sage: lines worth a look, a suggestion from the app. */}
      {toCheck > 0 && <T v="callout" color="sage-strong">{tn('ingredients.checkShort', toCheck)}</T>}
      {items.length > 0 && (
        <List>
          {items.map((i) => {
            const meta = metaOf(i);
            const a = amountOf(i);
            const amount = recipeAmount(a.quantity, a.unit) || '–';
            return (
              <ListRow key={i.key} onPress={() => setOpenKey(i.key)}
                title={titleOf(i)}
                meta={meta ? <T v="footnote" color={i.match === 'close' || i.suggestion_id ? 'sage-strong' : 'muted'}>{meta}</T> : undefined}
                trailing={(
                  // On the recipe, as on the list: the amount in grey; tapping it opens quantity and unit.
                  <Press accessibilityLabel={t('groceries.amountOf', { name: titleOf(i) })} onPress={() => setAmountKey(i.key)} hitSlop={8}
                    style={{ paddingVertical: space(2), paddingHorizontal: space(3), borderRadius: 10, backgroundColor: c.sunken }}>
                    <T v="callout" color="ink-2">{amount}</T>
                  </Press>
                )} />
            );
          })}
        </List>
      )}

      <SearchField value={draft} onChange={setDraft} placeholder={t('ingredients.add')} label={t('ingredients.add')}
        onEnter={() => parsed.name && add(exact ?? results[0] ?? null)} />
      {parsed.name ? (
        <View accessibilityLabel={t('groceries.suggestions')}>
          <List>
            {results.map((p) => {
              const name = productName(p, locale);
              const line = lineOf(p);
              return (
                <ListRow key={p.id}
                  title={<Highlight text={name} query={parsed.name} />}
                  trailing={(
                    <AmountControl name={name} amount={line ? amountOf(line) : null} units={unitsFor(p)} allUnits={lineUnits}
                      onAdd={() => add(p)} onChange={(a) => line && setAmount(line, a)} onRemove={() => line && remove(line.key)} />
                  )} />
              );
            })}
            {!exact && <CreateRow key="create" title={t('groceries.createRow', { name: parsed.name })} onPress={() => add(null)} />}
          </List>
        </View>
      ) : null}

      <AmountSheet open={!!amountItem} title={amountItem ? t('groceries.amountOf', { name: titleOf(amountItem) }) : ''}
        value={amountItem ? amountOf(amountItem) : { quantity: null, unit: null }}
        units={amountItem && productOf(amountItem) ? unitsFor(productOf(amountItem)!) : []} allUnits={lineUnits}
        onClose={() => setAmountKey(null)} onDone={(a) => { if (amountItem) setAmount(amountItem, a); setAmountKey(null); }} />

      <Sheet open={!!open} onClose={() => setOpenKey(null)} label={open ? titleOf(open) : ''}>
        {open && (
          <IngredientSheet key={open.key} item={open} title={titleOf(open)} catalog={catalog}
            suggestion={suggestionName(open)}
            onUpdate={(patch) => update(open.key, patch)}
            onRemove={() => { remove(open.key); setOpenKey(null); }}
            onClose={() => setOpenKey(null)} />
        )}
      </Sheet>
    </View>
  );
}

function IngredientSheet({
  item,
  title,
  catalog,
  suggestion,
  onUpdate,
  onRemove,
  onClose,
}: {
  item: DraftIngredient;
  title: string;
  suggestion: string | null;
  catalog: GroceryCatalog | null;
  onUpdate: (patch: Partial<DraftIngredient>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState(item.text);
  const commitText = () => {
    if (text.trim() && text.trim() !== item.text) onUpdate({ text: text.trim() });
  };

  const subtitle = [
    item.match === 'new' ? t('ingredients.newItem') : item.match === 'close' ? t('ingredients.check') : '',
    item.match === 'new' && suggestion ? t('ingredients.maybe', { name: suggestion }) : '',
  ].filter(Boolean).join(' · ');

  return (
    <>
      <SheetHeader title={title} subtitle={subtitle || undefined} />

      <View style={{ gap: space(3) }}>
        {item.match === 'close' && (
          <Button block variant="secondary" onPress={() => { onUpdate({ match: 'chosen' }); onClose(); }}>
            {t('ingredients.confirm', { name: title })}
          </Button>
        )}
        {item.match === 'new' && suggestion && (
          <Button block variant="secondary" onPress={() => {
            onUpdate({ product_id: item.suggestion_id!, match: 'chosen', suggestion_id: null }); onClose();
          }}>
            {t('ingredients.confirm', { name: suggestion })}
          </Button>
        )}
      </View>

      <Section label={t('ingredients.item')}>
        {changing ? (
          <ProductPicker catalog={catalog} value={search} onChange={setSearch} autoFocus
            placeholder={t('ingredients.searchItem')} label={t('ingredients.searchItem')}
            onPick={(p) => { onUpdate({ product_id: p?.id ?? null, match: p ? 'chosen' : 'new', suggestion_id: null }); onClose(); }} />
        ) : (
          <ChipRow>
            <Chip onPress={() => { setSearch(parseIngredientLine(item.text).name); setChanging(true); }}>{t('ingredients.change')}</Chip>
            {item.match !== 'new' && (
              <Chip onPress={() => { onUpdate({ product_id: null, match: 'new', suggestion_id: null }); onClose(); }}>{t('ingredients.makeNew')}</Chip>
            )}
          </ChipRow>
        )}
      </Section>

      <View style={{ marginTop: space(5) }}>
        <Field label={t('ingredients.line')}>
          <Input value={text} onChangeText={setText} returnKeyType="done" onSubmitEditing={commitText} onBlur={commitText} />
        </Field>
      </View>
      <View style={{ flexDirection: 'row', marginTop: space(3) }}>
        <Chip pressed={item.guessed} onPress={() => onUpdate({ guessed: !item.guessed })}>{t('ingredients.guessed')}</Chip>
      </View>

      <Button block variant="danger" style={{ marginTop: space(6) }} onPress={onRemove}>
        {t('ingredients.remove')}
      </Button>
    </>
  );
}
