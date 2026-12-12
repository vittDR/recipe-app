// "What do you need to buy?" after a match, from a recipe or for the week's
// meals (web/src/components/AddToListSheet.tsx). The loading and the writes
// are shared with the web app (@web/lib/listProposals.ts).

import { useEffect, useMemo, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { combineProposals, type ListProposal } from '@logic/groceries.ts';
import { productName } from '@logic/products.ts';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { learnStaples as recordChoices, loadProposalsMany, putLinesOnList, roundedUp, type MealForList } from '@web/lib/listProposals.ts';
import { potQuantity } from '@web/lib/portion.ts';
import { ingredientName, useGroceryCatalog } from '@web/lib/products.ts';
import { toggled } from '@web/lib/sets.ts';
import type { RecipeIngredient } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import { useAsync } from '@web/lib/useAsync.ts';
import { Button, Checkbox, List, ListRow, Sheet, SheetHeader, Spinner, toast } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

export { loadProposals, loadProposalsMany, type MealForList } from '@web/lib/listProposals.ts';

/** "a, b and c" in the app's language, where the engine knows how. */
export function listFormat(items: string[], locale: string): string {
  const LF = (Intl as { ListFormat?: new (l: string) => { format: (x: string[]) => string } }).ListFormat;
  return LF ? new LF(locale).format(items) : items.join(', ');
}

/**
 * Every ingredient of the meals, one line per product and unit however many
 * meals need it, the ones probably missing ticked (not a staple, not bought
 * recently, not already on the list). Every ticked line goes to the list, and
 * the meals are remembered as listed.
 */
export function AddToListSheet({ open, onClose, onAdded, meals }: {
  open: boolean;
  onClose: () => void;
  /** After the items went to the list (the sheet closes too). */
  onAdded?: () => void;
  meals: MealForList[];
}) {
  const { t, tn, locale } = useI18n();
  const { kitchenText } = useAmount();
  const { userId, household } = useSession();
  const hid = household!.id;
  const { data: catalog } = useGroceryCatalog(hid);
  const ingredientCatalog = useCatalog();
  const [busy, setBusy] = useState(false);

  // Rounded up to each product's step: 22 g of rice goes on the list as 100 g (roundedUp).
  const linesOf = (all: ListProposal<RecipeIngredient>[][]) => roundedUp(combineProposals(all,
    (k, i) => potQuantity(i, meals[k].recipe.servings, { factors: meals[k].potFactors, servings: meals[k].potServings }, ingredientCatalog)),
  catalog, ingredientCatalog);

  // Loaded each time the sheet opens; the same meals in a new array (a parent's
  // re-render) are not a reason to load again and reset the ticks.
  const mealsKey = meals.map((m) => `${m.mealId ?? m.recipe.id}:${m.ingredients.map((i) => i.id).join('.')}`).join(',');
  const loaded = useAsync(open ? () => loadProposalsMany(hid, meals.map((m) => m.ingredients)) : null, [open, hid, mealsKey]);
  const proposals = loaded.data;
  useEffect(() => { if (loaded.error) toast(t('app.error')); }, [loaded.error, t]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => (proposals ? linesOf(proposals) : []), [proposals, meals, ingredientCatalog, catalog]);
  /** Lines (product + unit) ticked to go on the list: the ones probably missing, until the person taps one. */
  const [ticks, setTicks] = useState<{ of: typeof proposals; keys: Set<string> } | null>(null);
  const picked = useMemo(() => (ticks && ticks.of === proposals ? ticks.keys : new Set(lines.filter((l) => l.add).map((l) => l.key))),
    [ticks, proposals, lines]);
  const setPicked = (keys: Set<string>) => setTicks({ of: proposals, keys });
  const toAdd = useMemo(() => lines.filter((l) => picked.has(l.key)), [lines, picked]);

  const learnStaples = async () => {
    const names = (await recordChoices(lines, picked)).flatMap((id) => {
      const p = catalog?.index.get(id);
      return p ? [productName(p, locale)] : [];
    });
    if (names.length > 0) toast(t('addToList.learned', { items: listFormat(names, locale) }));
  };

  // Through the list's queue, like every other list change (putLinesOnList).
  const add = async () => {
    setBusy(true);
    const result = await putLinesOnList({ householdId: hid, userId: userId!, catalog, meals, lines: toAdd, newId: randomUUID });
    setBusy(false);
    if (result !== 'unread') void learnStaples().catch(() => undefined);
    if (result !== 'ok') {
      toast(t('app.error'));
      return;
    }
    if (toAdd.length > 0) toast(t('addToList.added'));
    onClose();
    onAdded?.();
  };

  const several = meals.length > 1;
  /** What the recipes need when it was rounded up ("Needed: 22 g"), then the meals' days. */
  const metaOf = (l: (typeof lines)[number]) => [
    l.needed?.quantity && l.needed.quantity !== l.quantity ? t('addToList.needed', { amount: kitchenText(l.needed.quantity, l.needed.unit) }) : '',
    several ? l.meals.map((k) => meals[k].day).filter(Boolean).join(', ') : '',
  ].filter(Boolean).join(' · ') || undefined;
  return (
    <Sheet open={open} onClose={onClose} label={t('addToList.title')}>
      <SheetHeader title={t('addToList.title')} subtitle={t('addToList.subtitle')} />
      {proposals ? (
        lines.length > 0 && (
          <List>
            {lines.map((l) => {
              const name = ingredientName(l.ingredient, locale);
              const on = picked.has(l.key);
              const toggle = (v: boolean) => setPicked(toggled(picked, l.key, v));
              return (
                <ListRow key={l.key} title={name} onPress={() => toggle(!on)}
                  meta={metaOf(l)}
                  icon={<Checkbox checked={on} label={name} onChange={toggle} />}
                  value={kitchenText(l.quantity, l.unit) || undefined} />
              );
            })}
          </List>
        )
      ) : !loaded.error && <Spinner />}
      <Button block style={{ marginTop: space(6) }} disabled={busy || !proposals} onPress={() => void add()}>
        {toAdd.length === 0 && proposals ? t('addToList.nothing') : tn('addToList.add', toAdd.length)}
      </Button>
    </Sheet>
  );
}
