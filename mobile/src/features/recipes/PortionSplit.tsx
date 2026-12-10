// Who eats what, as on the web (web/src/components/PortionSplit.tsx): each
// plate's share of every part of the dish as served (the turkey in its sauce,
// the purée, the broccoli), with about how much it weighs; for a recipe
// without parts, its core lines (protein, starch, vegetables). Each plate has
// its kcal, protein, carbs, fat and fibre.
import { View } from 'react-native';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { portionText } from '@web/lib/eaters.ts';
import { componentShares, coreLines, potQuantity, shareFraction, type TablePlate } from '@web/lib/portion.ts';
import { groupIngredients, ingredientName } from '@web/lib/products.ts';
import type { Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import { Avatar, List, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

const row = { flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 44, paddingVertical: space(2), paddingHorizontal: space(6) } as const;

export function PortionSplit({ open, onClose, plates, recipe, ingredients }: {
  open: boolean;
  onClose: () => void;
  plates: TablePlate[];
  recipe: Pick<Recipe, 'servings' | 'components'>;
  /** The recipe's lines as written, for recipe.servings servings. */
  ingredients: RecipeIngredient[];
}) {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { memberColor } = useSession();
  const { linesAmount, number } = useAmount();
  const catalog = useCatalog();
  const recipeServings = recipe.servings;
  const shares = componentShares(recipe, ingredients, plates, catalog);
  const groups = shares ? [] : groupIngredients(coreLines(ingredients, recipeServings, catalog));
  const partName = (k: number) => {
    const names = recipe.components?.[k] ?? {};
    return names[locale] ?? names.en ?? Object.values(names)[0] ?? '';
  };
  // Grams once cooked, rounded to 5 g: an estimate, not a weighing.
  const grams = (g: number) => t('recipe.aboutGrams', { n: number(Math.max(5, Math.round(g / 5) * 5)) });

  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.splitTitle')}>
      <SheetHeader title={t('recipe.splitTitle')} subtitle={t(shares ? 'recipe.splitPartsSubtitle' : 'recipe.splitSubtitle')} />
      <View style={{ gap: space(7) }}>
        {plates.map((p) => {
          // The guests' plate has no name of its own.
          const name = p.guests ? t('recipe.splitGuests') : p.name;
          return (
            <View key={p.id} style={{ gap: space(3) }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
                {/* Colour = meaning: members in their colour (you, the partner in iris), extra eaters in sage. */}
                <Avatar name={name} color={p.member ? memberColor(p.id) : c.sage} />
                <View style={{ flex: 1 }}>
                  <T v="headline">{name}</T>
                  <T v="label" color="muted">
                    {[
                      // A member's plate is sized part by part, so a count of servings would mislead.
                      !p.member && tn('recipe.servings', p.servings, { count: portionText(p.servings) }),
                      t('recipe.kcal', { n: Math.round(p.kcal) }),
                      t('recipe.protein', { n: Math.round(p.protein_g) }),
                      p.carbs_g != null && t('recipe.carbs', { n: Math.round(p.carbs_g) }),
                      p.fat_g != null && t('recipe.fat', { n: Math.round(p.fat_g) }),
                      p.fibre_g != null && t('recipe.fibre', { n: Math.round(p.fibre_g) }),
                    ].filter(Boolean).join(' · ')}
                  </T>
                </View>
              </View>
              {shares && (
                <List>
                  {shares.get(p.id)!.map((part) => (
                    <View key={part.index} style={row}>
                      <T style={{ flex: 1 }}>{partName(part.index)}</T>
                      <T weight="600" style={{ fontVariant: ['tabular-nums'] }}>{shareFraction(part.share)}</T>
                      <T color="muted" style={{ minWidth: 64, textAlign: 'right' }}>{part.grams ? grams(part.grams) : ''}</T>
                    </View>
                  ))}
                </List>
              )}
              {groups.length > 0 && (
                <List>
                  {groups.map((g) => {
                    const plate = { factors: p.factors, servings: p.servings };
                    const lines = g.map((l) => ({ ...l, quantity: potQuantity(l, recipeServings, plate, catalog) }));
                    return (
                      <View key={g[0].id} style={row}>
                        <T weight="600" numberOfLines={1} style={{ width: 84, fontVariant: ['tabular-nums'] }}>{linesAmount(lines, catalog?.find(g[0].name))}</T>
                        <T style={{ flex: 1 }}>{ingredientName(g[0], locale)}</T>
                      </View>
                    );
                  })}
                </List>
              )}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}
