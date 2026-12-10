// Us > Account (the web app's screens/AccountSettings.tsx): the email
// (read-only), a new password in a sheet, signing out, and deleting the
// account (the delete-account function).
import { useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { changePassword, deleteAccount, PASSWORD_MIN } from '@web/lib/account.ts';
import { Button, confirmSheet, Field, Icon, List, ListRow, PasswordInput, Screen, Sheet, SheetHeader, T, toast } from '@/components/ui.tsx';
import { ErrorText } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function UsAccount() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { session, members, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    const alone = members.length <= 1;
    if (!(await confirmSheet(t('us.deleteConfirm'), {
      confirmLabel: t('us.deleteAccount'), detail: t(alone ? 'us.deleteDetailAlone' : 'us.deleteDetail'),
    }))) return;
    setDeleting(true);
    try {
      await deleteAccount();
      // The account is gone: drop the session here too; the gate goes back to the start.
      await signOut().catch(() => {});
    } catch {
      toast(t('app.error'));
      setDeleting(false);
    }
  };

  return (
    <Screen back="/us" title={t('us.account')}>
      <List style={{ marginTop: space(6) }}>
        <ListRow key="email" tile="plain" icon={<Icon name="mail" size={18} color={c['ink-2']} />} title={t('us.email')} meta={session?.user.email} />
        <ListRow key="password" tile="plain" icon={<Icon name="key" size={18} color={c['ink-2']} />} title={t('us.changePassword')}
          chevron onPress={() => setOpen(true)} />
      </List>
      {/* Signing out is a tertiary action (terracotta text); deleting the account stays quiet under it (it asks first). */}
      <View style={{ gap: space(3), marginTop: space(7) }}>
        <Button block variant="text" onPress={() => void signOut()}>{t('us.signOut')}</Button>
        <Button variant="text" disabled={deleting} onPress={() => void remove()}>
          <T v="callout" color="muted" weight="500">{t('us.deleteAccount')}</T>
        </Button>
      </View>
      <PasswordSheet open={open} onClose={() => setOpen(false)} />
    </Screen>
  );
}

function PasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const long = password.length >= PASSWORD_MIN;

  const close = () => {
    setPassword('');
    setError(null);
    onClose();
  };
  const save = async () => {
    if (!long) return;
    setBusy(true);
    const failed = await changePassword(password);
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    toast(t('us.passwordChanged'));
    close();
  };

  return (
    <Sheet open={open} onClose={close} label={t('us.changePassword')}>
      <SheetHeader title={t('us.changePassword')} />
      <View style={{ gap: space(4) }}>
        <Field label={t('us.newPassword')}>
          <PasswordInput showLabel={t('account.showPassword')} hideLabel={t('account.hidePassword')}
            autoComplete="new-password" textContentType="newPassword" autoFocus value={password}
            onChangeText={(v) => { setPassword(v); setError(null); }} accessibilityLabel={t('us.newPassword')}
            returnKeyType="done" onSubmitEditing={() => void save()} />
        </Field>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <View style={{ width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: long ? c['sage-strong'] : c['line-strong'] }}>
            <Icon name="check" size={11} strokeWidth={3} color={c.surface} />
          </View>
          <T v="footnote" color="muted">{t('us.passwordRule')}</T>
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        <Button block disabled={!long || busy} onPress={() => void save()} style={{ marginTop: space(4) }}>{t('us.savePassword')}</Button>
      </View>
    </Sheet>
  );
}
