// About this dish, from the "i" on the recipe photo (or the kcal and protein
// chips): the full macros, what's on your plate (scaled part by part, like the
// ingredients) against your dinner targets, then one serving; then its tags
// and where it comes from. Calories and protein are the recipe's stored
// numbers, as on the facts row; carbs, fat and fibre come from its
// ingredients (logic/classify.ts plateParts).
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';
import type { Macros } from '../lib/portion.ts';
import type { MemberGoals } from '../lib/types.ts';
import { Sheet, SheetHeader, Tag } from './ui.tsx';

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

export function AboutSheet({ open, onClose, title, plate, serving, goals, estimated, tags, source }: {
  open: boolean;
  onClose: () => void;
  /** The recipe's title, under the sheet's. */
  title: string;
  /** What's on your plate. */
  plate: Macros;
  /** One serving of the recipe as written. */
  serving: Macros;
  goals?: MemberGoals | null;
  estimated?: boolean;
  /** What it was classified as (Healthy, Mediterranean…), and its collection. */
  tags: string[];
  /** Where it comes from: a link. */
  source?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.about')}>
      <SheetHeader title={t('recipe.about')} subtitle={title} />
      <div className="macros-sheet">
        <section>
          <h3 className="t-label muted macros-sheet__heading">{t('macros.yourPlate')}</h3>
          <MacroList macros={plate} goals={goals} />
        </section>
        <section>
          <h3 className="t-label muted macros-sheet__heading">{t('macros.perServing')}</h3>
          <MacroList macros={serving} />
          {estimated && <p className="t-callout muted m-0 macros-sheet__note">{t('recipe.estimated')}</p>}
        </section>
        {tags.length > 0 && (
          <section>
            <h3 className="t-label muted macros-sheet__heading">{t('macros.tags')}</h3>
            <div className="chips">{tags.map((label) => <Tag key={label}>{label}</Tag>)}</div>
          </section>
        )}
        {source && <p className="t-callout muted m-0 about-sheet__source">{t('recipe.source')} : {source}</p>}
      </div>
    </Sheet>
  );
}
