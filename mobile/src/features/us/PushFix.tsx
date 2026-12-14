// The fix for notifications refused on this phone (Us, Notifications): the
// system settings, the only place to turn them back on. PushFix.web.tsx is
// the web build's. The caller draws the button.
import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { useI18n } from '@platform/i18n';

export function PushFix({ children }: { children: (label: string, onPress: () => void) => ReactNode }) {
  const { t } = useI18n();
  return <>{children(t('us.turnOn'), () => void Linking.openSettings())}</>;
}
