// The new-recipe sheet's "Link copied" card: one tap imports the link on the
// clipboard (copied from Instagram, TikTok or a browser). Native:
// mobile/src/features/recipes/CopiedLink.tsx.
//
// Browsers read the clipboard silently only once the person has allowed it
// (Chrome's "clipboard-read"); then the card shows the link. Otherwise it
// reads it on the tap (Safari shows its own Paste bubble).
import { useEffect, useState } from 'react';
import { Icon } from './Icon.tsx';
import { Button, toast } from './ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { linkIn, shortLink } from '../lib/pastedLink.ts';

const canRead = () => typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

/** Shown while `open`; `onImport` gets the copied link. */
export function CopiedLink({ open, onImport }: { open: boolean; onImport: (url: string) => void }) {
  const { t } = useI18n();
  // null: nothing to offer; '': read on tap; else the link.
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !canRead()) return;
    let live = true;
    (async () => {
      const state = await navigator.permissions?.query({ name: 'clipboard-read' as PermissionName })
        .then((p) => p.state).catch(() => 'prompt' as const);
      if (state === 'denied') return void (live && setCopied(null));
      if (state !== 'granted') return void (live && setCopied(''));
      const text = await navigator.clipboard.readText().catch(() => '');
      if (live) setCopied(linkIn(text));
    })();
    return () => { live = false; };
  }, [open]);

  if (copied === null) return null;
  const importCopied = async () => {
    const url = copied || linkIn(await navigator.clipboard.readText().catch(() => ''));
    if (url) onImport(url);
    else toast(t('import.noLinkCopied'));
  };

  return (
    <div className="card card--accent copied-link">
      <Icon name="clipboard" size={22} />
      <div className="copied-link__text">
        <strong>{copied ? t('import.copiedLink') : t('import.pasteCopied')}</strong>
        <span className="t-callout">{copied ? shortLink(copied) : t('import.pasteCopiedHint')}</span>
      </div>
      <Button small onClick={() => void importCopied()}>{t('import.importBtn')}</Button>
    </div>
  );
}
