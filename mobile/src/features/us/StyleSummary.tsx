// A person's style by kind of plate, in words, each one settable
// (docs/taste-profiles.md §3; the web app's components/StyleSummary.tsx). The
// caller saves what's set as a style edit: taste_signals kind 'style', value
// '<region>:<level>', one per kind of plate.
import { View } from 'react-native';
import { STYLE_LEVELS, type StyleLevel } from '@logic/profile.ts';
import type { StyleRegion } from '@logic/style.ts';
import { useI18n } from '@platform/i18n';
import { Section, Segmented } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

export function StyleRows({ summary, stated, onChange }: {
  /** The model's reading (style.ts styleSummary). */
  summary: { region: StyleRegion; level: StyleLevel }[];
  /** What the person set themselves: shown over the model's reading. */
  stated: Map<StyleRegion, StyleLevel>;
  onChange: (region: StyleRegion, level: StyleLevel) => void;
}) {
  const { t } = useI18n();
  return (
    <View style={{ gap: space(6) }}>
      {summary.map(({ region, level }) => (
        <Section key={region} label={t(`quiz.region.${region}`)} hint={t(`quiz.region.${region}Hint`)} flush>
          <Segmented<StyleLevel> label={t(`quiz.region.${region}`)} value={stated.get(region) ?? level}
            onChange={(l) => onChange(region, l)}
            options={STYLE_LEVELS.map((l) => ({ value: l, label: t(`quiz.level.${l}`) }))} />
        </Section>
      ))}
    </View>
  );
}
