// The fix for notifications blocked in the browser (Us, Notifications): a
// sheet with the steps to allow them again, for the browser in use (the web
// app's components/PushFix.tsx). PushFix.tsx is the phones'. The caller draws
// the button.
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { browserKind } from '@/lib/push.web.ts';
import { space } from '@/theme/index.tsx';
import { useI18n } from '@platform/i18n';

export function PushFix({ children }: { children: (label: string, onPress: () => void) => ReactNode }) {
  const { t, list } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      {children(t('us.howToFix'), () => setOpen(true))}
      <Sheet open={open} onClose={() => setOpen(false)} label={t('notifications.fix.title')}>
        <SheetHeader title={t('notifications.fix.title')} />
        <View style={{ gap: space(3), marginBottom: space(6) }}>
          {list(`notifications.fix.${browserKind()}`).map((step, i) => (
            <View key={step} style={{ flexDirection: 'row', gap: space(3) }}>
              <T v="callout" weight="600">{i + 1}.</T>
              <T v="callout" style={{ flex: 1 }}>{step}</T>
            </View>
          ))}
        </View>
        <Button block variant="secondary" onPress={() => setOpen(false)}>{t('app.done')}</Button>
      </Sheet>
    </>
  );
}
