// The recipe's full macros: what's on your plate (scaled part by part, like
// the ingredients) against your dinner targets, then one serving of the pot.
// Calories and protein are the recipe's stored numbers, as on the facts row;
// carbs, fat and fibre come from its ingredients (logic/classify.ts plateParts).
import { useI18n } from '../i18n/index.tsx';
import type { Macros } from '../lib/portion.ts';
import type { MemberGoals } from '../lib/types.ts';
import { Sheet, SheetHeader } from './ui.tsx';

const ROWS = [
  { key: 'kcal', label: 'goals.kcal', unit: 'goals.kcalUnit', goal: 'dinner_kcal' },
  { key: 'protein_g', label: 'goals.protein', unit: 'goals.gramsUnit', goal: 'dinner_protein_g' },
  { key: 'carbs_g', label: 'goals.carbs', unit: 'goals.gramsUnit', goal: 'dinner_carbs_g' },
  { key: 'fat_g', label: 'goals.fat', unit: 'goals.gramsUnit', goal: 'dinner_fat_g' },
  { key: 'fibre_g', label: 'goals.fibre', unit: 'goals.gramsUnit', goal: 'dinner_fibre_g' },
] as const;

function MacroList({ macros, goals }: { macros: Macros; goals?: MemberGoals | null }) {
  const { t } = useI18n();
  return (
    <div className="list macros">
      {ROWS.map((r) => {
        const value = macros[r.key];
        const target = goals?.[r.goal] ?? null;
        const unit = t(r.unit);
        return (
          <div key={r.key} className="macros__row">
            <span className="macros__label">{t(r.label)}</span>
            <span className="macros__value tabular">
              {value == null ? '—' : `${Math.round(value)} ${unit}`}
              {value != null && target != null && <span className="muted"> / {target} {unit}</span>}
            </span>
            {value != null && target != null && target > 0 && (
              <div className="progress macros__bar" role="presentation">
                <div style={{ width: `${Math.min(100, (value / target) * 100)}%` }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MacrosSheet({ open, onClose, plate, serving, goals, estimated }: {
  open: boolean;
  onClose: () => void;
  /** What's on your plate. */
  plate: Macros;
  /** One serving of the recipe as written. */
  serving: Macros;
  goals?: MemberGoals | null;
  estimated?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('macros.title')}>
      <SheetHeader title={t('macros.title')} subtitle={estimated ? t('recipe.estimated') : undefined} />
      <div className="macros-sheet">
        <section>
          <h3 className="t-label muted macros-sheet__heading">{t('macros.yourPlate')}</h3>
          <MacroList macros={plate} goals={goals} />
        </section>
        <section>
          <h3 className="t-label muted macros-sheet__heading">{t('macros.perServing')}</h3>
          <MacroList macros={serving} />
        </section>
      </div>
    </Sheet>
  );
}
