// Us > Preferences > Advanced (the web app's screens/Us.tsx, view
// "advanced"): their style by kind of plate, the one the decks read, settable.
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { Card, Screen, T } from '@/components/ui.tsx';
import { StyleRows } from '@/features/us/StyleSummary.tsx';
import { useStyleProfile } from '@/features/us/useStyleProfile.ts';
import { space } from '@/theme/index.tsx';

export default function UsAdvanced() {
  const { t } = useI18n();
  const { data, edited, setStyle } = useStyleProfile();
  return (
    <Screen back="/us/preferences" title={t('us.advanced')}>
      <Card style={{ gap: space(3) }}>
        <T v="headline">{t('quiz.summaryTitle')}</T>
        <T v="callout" color="muted">{t('us.styleHint')}</T>
        {data?.style ? (
          <View style={{ marginTop: space(3) }}>
            <StyleRows summary={data.style.summary} stated={new Map([...data.style.stated, ...edited])}
              onChange={(region, level) => void setStyle(region, level)} />
          </View>
        ) : data && <T v="callout" color="muted">{t('us.styleEmpty')}</T>}
      </Card>
    </Screen>
  );
}
