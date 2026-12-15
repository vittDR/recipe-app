// Which install screen this browser gets (shared/lib/install.ts), in the web
// build only: the native app is installed already.
import { Platform } from 'react-native';
import { installVariant as variantFor, type InstallVariant } from '@shared/lib/install.ts';

export { INSTALL_VARIANTS, type InstallVariant } from '@shared/lib/install.ts';

/** Opened from the Home Screen (or as an installed app), not in a browser tab. */
export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** The install screen for this browser, or null: not the web, already installed, or not on iOS. */
export function installVariant(): InstallVariant | null {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return null;
  return variantFor(navigator.userAgent, navigator.maxTouchPoints, isStandalone());
}
