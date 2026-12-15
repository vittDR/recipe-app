// Type "2 citrons": suggestions from the household's items as you type, or
// add it as a new item.

import { View } from 'react-native';
import { parseIngredientLine, type ParsedIngredient } from '@logic/ingredients.ts';
import { productName, type Product } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { searchProducts, type GroceryCatalog } from '@shared/lib/products.ts';
import { CreateRow, Icon, Input, List, ListRow, RoundButton } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

/**
 * Used by the recipe ingredient editor.
 * `onPick(null, …)` means a new item named `parsed.name`.
 */
export function ProductPicker({
  catalog,
  value,
  onChange,
  onPick,
  placeholder,
  label,
  metaOf,
  autoFocus,
}: {
  catalog: GroceryCatalog | null;
  value: string;
  onChange: (v: string) => void;
  onPick: (product: Product | null, parsed: ParsedIngredient) => void;
  placeholder: string;
  label: string;
  /** Second line under a suggestion (its aisle, "on the list"…). */
  metaOf?: (p: Product) => string;
  autoFocus?: boolean;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const parsed = parseIngredientLine(value);
  const { results, exact } = searchProducts(catalog, parsed.name, { limit: 5 });
  const submit = () => {
    if (parsed.name) onPick(exact ?? null, parsed);
  };

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <Input value={value} placeholder={placeholder} accessibilityLabel={label} autoFocus={autoFocus}
          onChangeText={onChange} returnKeyType="done" autoComplete="off" autoCorrect={false} submitBehavior="submit"
          onSubmitEditing={submit} style={{ flex: 1 }} />
        <RoundButton tone="surface" onPress={submit} disabled={!parsed.name} label={label} />
      </View>

      {parsed.name !== '' && (results.length > 0 || !exact) && (
        <List style={{ marginTop: space(3) }}>
          {results.map((p) => (
            <ListRow key={p.id} title={productName(p, locale)} meta={metaOf?.(p)}
              trailing={<Icon name="plus" size={20} color={c['accent-text']} />}
              onPress={() => onPick(p, parsed)} />
          ))}
          {!exact && (
            <CreateRow title={t('groceries.create', { name: parsed.name })} meta={t('groceries.newItem')} onPress={() => onPick(null, parsed)} />
          )}
        </List>
      )}
    </>
  );
}
