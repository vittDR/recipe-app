// What a search finds to add, as the "I don't eat", allergies, tastes and
// staples searches list it: ingredient groups first ("Cheese (all)", with how
// many items each holds), then catalogue items, then optionally a row to
// create the item typed.
import { productName, type IngredientGroup, type Product } from '@logic/products.ts';
import { groupName } from '@shared/lib/products.ts';
import { useI18n } from '@platform/i18n';
import { CreateRow, Icon, List, ListRow } from '@/components/ui.tsx';

export function PickResults({ groups = [], products, onGroup, onProduct, create }: {
  groups?: IngredientGroup[];
  products: Product[];
  onGroup?: (g: IngredientGroup) => void;
  onProduct: (p: Product) => void;
  /** A last row creating the typed name as a new item. */
  create?: { name: string; onPress: () => void };
}) {
  const { t, locale } = useI18n();
  if (groups.length + products.length === 0 && !create) return null;
  return (
    <List>
      {groups.map((g) => (
        <ListRow key={g.key} title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
          trailing={<Icon name="plus" size={20} />} onPress={() => onGroup?.(g)} />
      ))}
      {products.map((p) => (
        <ListRow key={p.id} title={productName(p, locale)} trailing={<Icon name="plus" size={20} />} onPress={() => onProduct(p)} />
      ))}
      {create && (
        <CreateRow key="create" title={t('groceries.createRow', { name: create.name })} meta={t('groceries.createRowHint')} onPress={create.onPress} />
      )}
    </List>
  );
}
