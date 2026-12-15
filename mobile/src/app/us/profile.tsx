// Us > App settings: language, and light / dark / automatic (per device). The
// password and signing out moved to Us › Account. The build at the bottom,
// dimmed (which version this phone is running: app.config.js).
import Constants from 'expo-constants';
import { LANGUAGE_NAMES, LANGUAGES, useI18n, type Language } from '@platform/i18n';
import { Screen, Section, Segmented, T } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';
import { DARK_MODE_ENABLED, THEMES, useTheme, type ThemePref } from '@/theme/index.tsx';

export default function UsProfile() {
  const { t, language, setLanguage } = useI18n();
  const { pref, setPref } = useTheme();

  return (
    <Screen back="/us" title={t('profile.title')}>
      <Section label={t('account.language')}>
        <Segmented<Language> label={t('account.language')} value={language} onChange={setLanguage}
          options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] }))} />
      </Section>

      <Section label={t('profile.appearance')} hint={t(DARK_MODE_ENABLED ? 'profile.appearanceHint' : 'profile.appearanceSoon')}>
        <Segmented<ThemePref> label={t('profile.appearance')} value={pref} onChange={setPref} disabled={!DARK_MODE_ENABLED}
          options={THEMES.map((v) => ({ value: v, label: t(`profile.themes.${v}`) }))} />
      </Section>

      <T v="footnote" color="muted" center style={{ marginTop: space(8), opacity: 0.7 }}>
        {t('profile.build', { v: String(Constants.expoConfig?.extra?.build ?? 'dev') })}
      </T>
    </Screen>
  );
}
