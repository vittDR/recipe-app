// About this dish, from the "i" on the recipe photo (or the kcal and protein
// chips), as on the web (web/src/components/AboutSheet.tsx): the full macros,
// what's on your plate (scaled part by part, like the ingredients) against
// your dinner targets, then one serving; then its tags and where it comes
// from. Calories and protein are the recipe's stored numbers, as on the facts
// row; carbs, fat and fibre come from its ingredients (logic/classify.ts plateParts).
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import type { Macros } from '@web/lib/portion.ts';
import type { MemberGoals } from '@web/lib/types.ts';
import { List, ProgressBar, Sheet, SheetHeader, T, Tag } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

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
    <List>
      {ROWS.map((r) => {
        const value = macros[r.key];
        const target = goals?.[r.goal] ?? null;
        const unit = t(r.unit);
        return (
          <View key={r.key} style={{ paddingVertical: space(4), paddingHorizontal: space(6), gap: space(2) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space(3) }}>
              <T>{t(r.label)}</T>
              <T weight="600" style={{ fontVariant: ['tabular-nums'] }}>
                {value == null ? '—' : `${Math.round(value)} ${unit}`}
                {value != null && target != null && <T color="muted" weight="400"> / {target} {unit}</T>}
              </T>
            </View>
            {value != null && target != null && target > 0 && <ProgressBar value={value} max={target} />}
          </View>
        );
      })}
    </List>
  );
}

function Heading({ children }: { children: string }) {
  return <T v="label" color="muted" accessibilityRole="header" style={{ marginHorizontal: space(1), marginBottom: space(3) }}>{children}</T>;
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
  /** Where it comes from: a link (a Press opening it). */
  source?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('recipe.about')}>
      <SheetHeader title={t('recipe.about')} subtitle={title} />
      <View style={{ gap: space(7) }}>
        <View>
          <Heading>{t('macros.yourPlate')}</Heading>
          <MacroList macros={plate} goals={goals} />
        </View>
        <View>
          <Heading>{t('macros.perServing')}</Heading>
          <MacroList macros={serving} />
          {estimated && <T v="callout" color="muted" style={{ marginTop: space(3), marginHorizontal: space(1) }}>{t('recipe.estimated')}</T>}
        </View>
        {tags.length > 0 && (
          <View>
            <Heading>{t('macros.tags')}</Heading>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {tags.map((label) => <Tag key={label}>{label}</Tag>)}
            </View>
          </View>
        )}
        {source != null && source !== false && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space(1), marginHorizontal: space(1) }}>
            <T v="callout" color="muted">{t('recipe.source')} :</T>
            {source}
          </View>
        )}
      </View>
    </Sheet>
  );
}
