// "Plan for a day" from a recipe page: the DateSheet over the household's
// dinners (lib/planDay.ts). Native: mobile/src/features/recipes/PlanSheet.tsx.
import { DateSheet } from '../../components/Choice.tsx';
import { confirmSheet } from '../../components/ui.tsx';
import { usePlanDay } from '../../lib/planDay.ts';
import type { Recipe } from '../../lib/types.ts';

const confirm = (question: string, confirmLabel: string) => confirmSheet(question, { confirmLabel });

export function PlanSheet({ open, onClose, recipe }: {
  open: boolean;
  onClose: () => void;
  recipe: Pick<Recipe, 'id' | 'title' | 'language' | 'translations'>;
}) {
  const plan = usePlanDay(recipe, open, confirm);
  return (
    <DateSheet open={open} onClose={onClose} title={plan.title} subtitle={plan.subtitle}
      today={plan.today} meals={plan.meals} busy={plan.busy} action={plan.action}
      onPick={(d) => void plan.pick(d).then((ok) => ok && onClose())} />
  );
}
