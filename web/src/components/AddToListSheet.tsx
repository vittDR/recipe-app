import { useEffect, useMemo, useState } from 'react';
import { combineProposals, type ListProposal } from '@logic/groceries.ts';
import { productName } from '@logic/products.ts';
import { useI18n } from '../i18n/index.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { learnStaples as recordChoices, loadProposalsMany, putLinesOnList, roundedUp, type MealForList } from '../lib/listProposals.ts';
import { potQuantity } from '../lib/portion.ts';
import { ingredientName, useGroceryCatalog } from '../lib/products.ts';
import { useSession } from '../lib/session.tsx';
import { toggled } from '../lib/sets.ts';
import { useAmount } from '../lib/units.ts';
import { useAsync } from '../lib/useAsync.ts';
import type { RecipeIngredient } from '../lib/types.ts';
import { Button, Checkbox, ListRow, Sheet, SheetHeader, toast } from './ui.tsx';

export { loadProposals, loadProposalsMany, type MealForList } from '../lib/listProposals.ts';

/**
 * "What do you need to buy?": every ingredient of the meals, one line per
 * product and unit however many meals need it, the ones probably missing
 * ticked (not a staple, not bought recently, not already on the list). Every
 * ticked line goes to the list, and the meals are remembered as listed.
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

  // Through the list's queue, like every other list change (putLinesOnList).
  const add = async () => {
    setBusy(true);
    const result = await putLinesOnList({ householdId: hid, userId: userId!, catalog, meals, lines: toAdd, newId: () => crypto.randomUUID() });
    setBusy(false);
    if (result !== 'unread') void learnStaples();
    if (result !== 'ok') {
      toast(t('app.error'));
      return;
    }
    if (toAdd.length > 0) toast(t('addToList.added'));
    onClose();
    onAdded?.();
  };

  const learnStaples = async () => {
    const names = (await recordChoices(lines, picked)).flatMap((id) => {
      const p = catalog?.index.get(id);
      return p ? [productName(p, locale)] : [];
    });
    if (names.length > 0) toast(t('addToList.learned', { items: new Intl.ListFormat(locale).format(names) }));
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
      {proposals && (
        <div className="list">
          {lines.map((l) => {
            const name = ingredientName(l.ingredient, locale);
            const on = picked.has(l.key);
            return (
              <ListRow key={l.key} title={name}
                meta={metaOf(l)}
                icon={(
                  <Checkbox checked={on} label={name} onChange={(v) => setPicked(toggled(picked, l.key, v))} />
                )}
                value={kitchenText(l.quantity, l.unit) || undefined} />
            );
          })}
        </div>
      )}
      <Button className="sheet__actions" block disabled={busy || !proposals} onClick={() => void add()}>
        {toAdd.length === 0 && proposals ? t('addToList.nothing') : tn('addToList.add', toAdd.length)}
      </Button>
    </Sheet>
  );
}
