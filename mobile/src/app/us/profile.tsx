// Us > App settings: language, and light / dark / automatic (per device). The
// password and signing out moved to Us › Account.
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '@platform/i18n';
import { Screen, Section, Segmented } from '@/components/ui.tsx';
import { THEMES, useTheme, type ThemePref } from '@/theme/index.tsx';

export default function UsProfile() {
  const { t, locale, setLocale } = useI18n();
  const { pref, setPref } = useTheme();

  return (
    <Screen back="/us" title={t('profile.title')}>
      <Section label={t('account.language')}>
        <Segmented<Locale> label={t('account.language')} value={locale} onChange={setLocale}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
      </Section>

      <Section label={t('profile.appearance')} hint={t('profile.appearanceHint')}>
        <Segmented<ThemePref> label={t('profile.appearance')} value={pref} onChange={setPref}
          options={THEMES.map((v) => ({ value: v, label: t(`profile.themes.${v}`) }))} />
      </Section>
    </Screen>
  );
}
