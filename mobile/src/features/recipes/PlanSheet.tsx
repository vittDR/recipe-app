// "Plan for a day" from a recipe page: the DateSheet over the household's
// dinners (@web/lib/planDay.ts). Web: web/src/screens/recipes/PlanSheet.tsx.
import { usePlanDay } from '@web/lib/planDay.ts';
import type { Recipe } from '@web/lib/types.ts';
import { DateSheet } from '@/components/Choice.tsx';
import { confirmSheet } from '@/components/ui.tsx';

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
