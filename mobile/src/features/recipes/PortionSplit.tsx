// The split, read-only. How to serve: one row per part of the dish as served
// (the turkey in its sauce, the purée, the broccoli) and a bar shared out
// between the plates, each person's segment in their colour with their share;
// a part whose lines go out differently (more chicken here, more peppers
// there) gets a bar for each, named by its ingredients;
// for a recipe without parts, its core lines (protein, starch, vegetables)
// with the pot's amount. Then on each
// plate: kcal, protein, carbs, fat and fibre, two plates to a row.
import { StyleSheet, View } from 'react-native';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { portionText } from '@shared/lib/eaters.ts';
import { componentShares, coreLines, potQuantity, shareFraction, type TablePlate } from '@shared/lib/portion.ts';
import { groupIngredients, ingredientName } from '@shared/lib/products.ts';
import type { Recipe, RecipeIngredient } from '@shared/lib/types.ts';
import { useAmount } from '@shared/lib/units.ts';
import { Avatar, Section, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

/** A row of How to serve: what it is, how much, and its bars: each plate's share (0..1, the plates' order). */
interface ServeRow {
  key: string;
  name: string;
  amount: string;
  /** One bar, or one per group of its lines served apart, named by them. */
  bars: { key: string; label: string | null; shares: number[] }[];
}

/** Below this share a segment has room for its fraction only, not the initial too. */
const ROOM_FOR_INITIAL = 0.2;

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
  const { linesAmount } = useAmount();
  const catalog = useCatalog();
  const recipeServings = recipe.servings;
  // The guests' plate has no name of its own. Colour = meaning: members in
  // their colour (you, the partner in iris), extra eaters and guests in sage.
  const nameOf = (p: TablePlate) => (p.guests ? t('recipe.splitGuests') : p.name);
  const colorOf = (p: TablePlate) => (p.member ? memberColor(p.id) : c.sage);

  const shares = componentShares(recipe, ingredients, plates, catalog);
  const rows: ServeRow[] = shares
    ? (recipe.components ?? []).map((names, k) => {
      const { groups } = shares[k];
      // Named by its ingredients when there's more than one bar: "Poulet", then "Poivrons, oignon rouge".
      const label = (ls: RecipeIngredient[]) => [...new Set(ls.map((l) => ingredientName(l, locale)))].join(', ');
      return {
        key: `part:${k}`,
        name: names[locale] ?? names.en ?? Object.values(names)[0] ?? '',
        amount: '',
        bars: groups.map((g) => ({ key: g.part, label: groups.length > 1 ? label(g.lines) : null, shares: g.shares })),
      };
    })
    : groupIngredients(coreLines(ingredients, recipeServings, catalog)).map((g) => {
      const entry = catalog?.find(g[0].name);
      // Each plate's quantity of the line, then the pot's (the plates' sum).
      const per = plates.map((p) => g.map((l) => potQuantity(l, recipeServings, { factors: p.factors, servings: p.servings }, catalog, ingredients) ?? 0));
      const byPlate = per.map((qs) => qs.reduce((a, b) => a + b, 0));
      const all = byPlate.reduce((a, b) => a + b, 0);
      const servings = plates.reduce((n, p) => n + p.servings, 0) || 1;
      return {
        key: g[0].id,
        name: ingredientName(g[0], locale),
        amount: linesAmount(g.map((l, i) => ({ ...l, quantity: per.reduce((sum, qs) => sum + qs[i], 0) || null })), entry),
        // No amount to go by: shared by servings.
        bars: [{ key: 'all', label: null, shares: all > 0 ? byPlate.map((q) => q / all) : plates.map((p) => p.servings / servings) }],
      };
    });

  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.splitTitle')}>
      <SheetHeader title={t('recipe.splitTitle')} subtitle={t('recipe.splitSubtitle')} onClose={onClose} />
      {rows.length > 0 && (
        <Section label={t('recipe.splitServing')} flush>
          <View style={{ backgroundColor: c.surface, borderRadius: 18, overflow: 'hidden' }}>
            {rows.map((r, n) => (
              <View key={r.key} accessible
                accessibilityLabel={[r.name, r.amount, ...r.bars.flatMap((b) => [b.label,
                  ...plates.map((p, i) => t('recipe.splitShare', { name: nameOf(p), share: shareFraction(b.shares[i]) }))])].filter(Boolean).join(', ')}
                style={[styles.serve, n > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(3) }}>
                  <T style={{ flex: 1 }}>{r.name}</T>
                  {!!r.amount && <T v="callout" color="muted" style={styles.num}>{r.amount}</T>}
                </View>
                {r.bars.map((b) => (
                  <View key={b.key}>
                    {b.label && <T v="footnote" color="muted" numberOfLines={1} style={{ marginTop: space(3) }}>{b.label}</T>}
                    <ShareBar shares={b.shares} plates={plates} nameOf={nameOf} colorOf={colorOf} compact={!!b.label} />
                  </View>
                ))}
              </View>
            ))}
          </View>
        </Section>
      )}
      <Section label={t('recipe.splitPlates')} style={{ marginBottom: space(2) }}>
        <View style={{ gap: space(4) }}>
          {pairs(plates).map((pair) => (
            // Half the row each (an odd plate out keeps its half), the gap split between them.
            <View key={pair[0].id} style={{ flexDirection: 'row', marginHorizontal: -space(4) / 2 }}>
              {pair.map((p) => (
                <View key={p.id} style={styles.column}>
                <View style={[styles.plate, { backgroundColor: c.surface }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginBottom: space(2) }}>
                    <Avatar name={nameOf(p)} color={colorOf(p)} size={26} border={c.surface} />
                    <View style={{ flex: 1 }}>
                      <T weight="600" numberOfLines={1} style={{ fontSize: 15 }}>{nameOf(p)}</T>
                      {/* A member's plate is sized part by part, so a count of servings would mislead. */}
                      {!p.member && (
                        <T v="footnote" color="muted" numberOfLines={1}>{tn('recipe.servings', Math.max(1, p.servings), { count: portionText(p.servings) })}</T>
                      )}
                    </View>
                  </View>
                  <Macro label={t('goals.kcal')} value={t('recipe.kcal', { n: Math.round(p.kcal) })} />
                  <Macro label={t('goals.protein')} value={t('recipe.grams', { n: Math.round(p.protein_g) })} />
                  {p.carbs_g != null && <Macro label={t('goals.carbs')} value={t('recipe.grams', { n: Math.round(p.carbs_g) })} />}
                  {p.fat_g != null && <Macro label={t('goals.fat')} value={t('recipe.grams', { n: Math.round(p.fat_g) })} />}
                  {p.fibre_g != null && <Macro label={t('goals.fibre')} value={t('recipe.grams', { n: Math.round(p.fibre_g) })} />}
                </View>
                </View>
              ))}
            </View>
          ))}
        </View>
      </Section>
    </Sheet>
  );
}

/** Two at a time, for rows of two cards. */
function pairs<T>(xs: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 2) out.push(xs.slice(i, i + 2));
  return out;
}

/** A plate's macro: its label on the left, the amount on the right. */
function Macro({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(2), minHeight: 22 }}>
      <T v="callout" color="muted" numberOfLines={1} style={{ flexShrink: 1, fontSize: 13.5 }}>{label}</T>
      <T v="callout" weight="600" style={[styles.num, { fontSize: 13.5 }]}>{value}</T>
    </View>
  );
}

/**
 * A part shared out: one segment per plate, as wide as its share, in the
 * plate's colour, with the initial on the outer side and the fraction inside
 * ("V ⅗ | ⅖ L"). A plate with none of it has no segment.
 */
function ShareBar({ shares, plates, nameOf, colorOf, compact }: {
  shares: number[]; plates: TablePlate[]; nameOf: (p: TablePlate) => string; colorOf: (p: TablePlate) => string;
  /** Under its own label: closer to it. */
  compact?: boolean;
}) {
  const { c } = useTheme();
  const segments = plates.map((p, i) => ({ p, share: shares[i] ?? 0 })).filter((s) => s.share >= 0.01);
  return (
    <View style={{ flexDirection: 'row', gap: 3, height: 30, marginTop: compact ? space(2) : space(3) }}>
      {segments.map(({ p, share }, i) => {
        const first = i === 0;
        const last = i === segments.length - 1;
        const initial = share >= ROOM_FOR_INITIAL ? nameOf(p).slice(0, 1).toUpperCase() : null;
        const label = (s: string) => <T v="label" weight="700" color="on-accent" numberOfLines={1} style={styles.num}>{s}</T>;
        return (
          <View key={p.id} style={{
            flex: share, minWidth: 28, backgroundColor: colorOf(p), flexDirection: 'row', alignItems: 'center',
            justifyContent: initial ? 'space-between' : 'center', paddingHorizontal: initial ? space(4) : space(1),
            borderTopLeftRadius: first ? 9 : 3, borderBottomLeftRadius: first ? 9 : 3,
            borderTopRightRadius: last ? 9 : 3, borderBottomRightRadius: last ? 9 : 3,
          }}>
            {/* The first plate's initial leads; the others' close the segment. */}
            {initial && first && label(initial)}
            {label(shareFraction(share))}
            {initial && !first && label(initial)}
          </View>
        );
      })}
      {segments.length === 0 && <View style={{ flex: 1, borderRadius: 9, backgroundColor: c.sunken }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  serve: { paddingVertical: space(5), paddingHorizontal: space(6) },
  column: { width: '50%', paddingHorizontal: space(4) / 2 },
  plate: { flex: 1, borderRadius: 14, padding: space(5) },
  num: { fontVariant: ['tabular-nums'] },
});
