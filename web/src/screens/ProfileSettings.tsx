// Us › App settings: language, and light / dark / automatic (per device);
// the build at the bottom, dimmed (which version this phone is running).
// The password moved to Us › Account.
import { useState } from 'react';
import { Screen, Section, Segmented } from '../components/ui.tsx';
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '../i18n/index.tsx';
import { DARK_MODE_ENABLED, THEMES, getTheme, setTheme, type Theme } from '../lib/theme.ts';

export function ProfileSettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const [theme, setThemeState] = useState<Theme>(getTheme);

  const chooseTheme = (next: Theme) => {
    setThemeState(next);
    setTheme(next);
  };

  return (
    <Screen back="/us" title={t('profile.title')}>
      <Section label={t('account.language')} flush>
        <Segmented<Locale> label={t('account.language')} value={locale} onChange={setLocale}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
      </Section>

      <Section label={t('profile.appearance')} hint={t(DARK_MODE_ENABLED ? 'profile.appearanceHint' : 'profile.appearanceSoon')}>
        <Segmented<Theme> label={t('profile.appearance')} value={theme} onChange={chooseTheme} disabled={!DARK_MODE_ENABLED}
          options={THEMES.map((v) => ({ value: v, label: t(`profile.themes.${v}`) }))} />
      </Section>

      <p className="build-stamp">{t('profile.build', { v: __BUILD__ })}</p>
    </Screen>
  );
}
