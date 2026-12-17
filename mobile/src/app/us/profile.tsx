// Us > App settings: language, and light / dark / automatic (per device). The
// password and signing out moved to Us › Account. The build at the bottom,
// dimmed (which version this phone is running: app.config.js).
import Constants from 'expo-constants';
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '@platform/i18n';
import { useSession } from '@platform/session';
import { Screen, Section, Segmented, T } from '@/components/ui.tsx';
import { space, THEMES, useTheme, type ThemePref } from '@/theme/index.tsx';

export default function UsProfile() {
  const { t, locale, setLocale } = useI18n();
  const { saveLocale } = useSession();
  const pickLocale = (l: Locale) => {
    setLocale(l);
    void saveLocale(l);
  };
  const { pref, setPref } = useTheme();

  return (
    <Screen back="/us" title={t('profile.title')}>
      <Section label={t('account.language')}>
        <Segmented<Locale> label={t('account.language')} value={locale} onChange={pickLocale}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
      </Section>

      <Section label={t('profile.appearance')} hint={t('profile.appearanceHint')}>
        <Segmented<ThemePref> label={t('profile.appearance')} value={pref} onChange={setPref}
          options={THEMES.map((v) => ({ value: v, label: t(`profile.themes.${v}`) }))} />
      </Section>

      <T v="footnote" color="muted" center style={{ marginTop: space(8), opacity: 0.7 }}>
        {t('profile.build', { v: String(Constants.expoConfig?.extra?.build ?? 'dev') })}
      </T>
    </Screen>
  );
}
