// The new-recipe sheet's "Link copied" card: one tap imports the link on the
// clipboard (copied from Instagram, TikTok or a browser). Web: CopiedLink in
// web/src/screens/recipes/Recipes.tsx.
//
// iOS asks before an app reads the clipboard, so there the card shows only that
// something was copied, and Apple's own Paste button reads it without asking
// (its label can't be changed). Elsewhere the app reads it and shows the link.
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useI18n } from '@platform/i18n';
import { linkIn, shortLink } from '@web/lib/pastedLink.ts';
import { Button, Card, Icon, T, toast } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

const NATIVE_PASTE = Platform.OS === 'ios' && Clipboard.isPasteButtonAvailable;

/** Shown while `open`; `onImport` gets the copied link. */
export function CopiedLink({ open, onImport }: { open: boolean; onImport: (url: string) => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  // null: nothing to offer; '': something copied, not read yet (iOS); else the link.
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!open || Platform.OS === 'web') return;
    let live = true;
    (async () => {
      if (NATIVE_PASTE) {
        // Asking whether there is text doesn't prompt; reading it would.
        const has = (await Clipboard.hasUrlAsync().catch(() => false)) || (await Clipboard.hasStringAsync().catch(() => false));
        if (live) setCopied(has ? '' : null);
        return;
      }
      const text = await Clipboard.getStringAsync().catch(() => '');
      if (live) setCopied(linkIn(text));
    })();
    return () => { live = false; };
  }, [open]);

  if (copied === null) return null;
  const pasted = (text: string) => {
    const url = linkIn(text);
    if (url) onImport(url);
    else toast(t('import.noLinkCopied'));
  };

  return (
    <Card tone="accent" style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), paddingVertical: space(4), marginBottom: space(4) }}>
      <Icon name="clipboard" size={22} color={c['accent-text']} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <T weight="600">{copied ? t('import.copiedLink') : t('import.pasteCopied')}</T>
        <T v="callout" color="ink-2" numberOfLines={1}>{copied ? shortLink(copied) : t('import.pasteCopiedHint')}</T>
      </View>
      {copied ? (
        <Button small onPress={() => onImport(copied)}>{t('import.importBtn')}</Button>
      ) : (
        <Clipboard.ClipboardPasteButton
          acceptedContentTypes={['plain-text', 'url']}
          displayMode="labelOnly" cornerStyle="capsule"
          backgroundColor={c.accent} foregroundColor={c['on-accent']}
          style={{ width: 96, height: 40 }}
          onPress={(data) => { if (data.type === 'text') pasted(data.text); }} />
      )}
    </Card>
  );
}
