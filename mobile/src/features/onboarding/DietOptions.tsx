// The four diets as radio cards (the web app's Diet.tsx DietOptions), each
// with its icon in a tile tinted by meaning; shared with Us > Diet.
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { DIET_ICONS } from '@web/lib/diet.ts';
import { DIETS, type Diet } from '@web/lib/types.ts';
import { Icon, Press, T } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

/** A card that is one choice of several: icon tile, title, a line under it, the radio. */
export function OptionCard({ on, onPress, icon, tile, title, meta }: {
  on: boolean; onPress: () => void; icon?: Parameters<typeof Icon>[0]['name']; tile?: 'accent' | 'sage' | 'iris';
  title: string; meta?: string;
}) {
  const { c, shadow } = useTheme();
  const tiles = { accent: [c['accent-tile'], c['accent-text']], sage: [c['sage-soft'], c['sage-strong']], iris: [c['iris-soft'], c['iris-strong']] } as const;
  return (
    <Press onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={meta ? `${title}, ${meta}` : title}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: space(4), padding: space(5), borderRadius: radius.xl,
        backgroundColor: on ? c['accent-soft'] : c.surface, boxShadow: on ? `inset 0 0 0 1.5px ${c['accent-border']}` : shadow.card,
      }}>
      {icon && tile && (
        <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tiles[tile][0] }}>
          <Icon name={icon} size={22} color={tiles[tile][1]} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <T v="headline">{title}</T>
        {meta && <T v="footnote" color="muted">{meta}</T>}
      </View>
      <Radio on={on} />
    </Press>
  );
}

export function Radio({ on }: { on: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: on ? 0 : 2, borderColor: c['line-strong'], backgroundColor: on ? c.accent : undefined, alignItems: 'center', justifyContent: 'center' }}>
      {on && <Icon name="check" size={14} strokeWidth={3} color={c['on-accent']} />}
    </View>
  );
}

export function DietOptions({ value, onChange }: { value: Diet; onChange: (d: Diet) => void }) {
  const { t } = useI18n();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('tastes.diet')} style={{ gap: space(3) }}>
      {DIETS.map((d) => (
        <OptionCard key={d} on={value === d} onPress={() => onChange(d)} icon={DIET_ICONS[d].icon} tile={DIET_ICONS[d].tile}
          title={t(`tastes.diets.${d}`)} meta={t(`tastes.dietMeta.${d}`)} />
      ))}
    </View>
  );
}
