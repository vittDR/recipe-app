// Notifications blocked in the browser: the steps to allow them again, for
// the browser in use (Us and Notifications, "How to fix").
import { useI18n } from '../i18n/index.tsx';
import { browserKind } from '../lib/push.ts';
import { Button, Sheet, SheetHeader } from './ui.tsx';

export function PushFixSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, list } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('notifications.fix.title')}>
      <SheetHeader title={t('notifications.fix.title')} />
      <ol className="push-fix">
        {list(`notifications.fix.${browserKind()}`).map((step) => <li key={step}>{step}</li>)}
      </ol>
      <div className="sheet__actions">
        <Button block variant="secondary" onClick={onClose}>{t('app.done')}</Button>
      </div>
    </Sheet>
  );
}
