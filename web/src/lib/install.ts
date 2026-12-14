// Which install screen a browser gets (design/onboarding/HANDOFF.md, 02
// Install), shared by both apps: the web app (lib/onboarding.ts) and the
// native app's web build (mobile/src/lib/install.ts). Platform-free: the
// caller passes what the browser reports.

/** The four install screens: Safari 26+, Safari 18 and older, Chrome on iOS, anything else (sent to Safari). */
export type InstallVariant = 'safari26' | 'safari18' | 'chrome' | 'other';
export const INSTALL_VARIANTS: InstallVariant[] = ['safari26', 'safari18', 'chrome', 'other'];

/** iPhone, iPod, or an iPad (which reports a Mac user agent but has touch). */
function isIos(ua: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/**
 * Which install screen, or null when there's nothing to install: already
 * opened from the Home Screen, or not on iOS (other platforms aren't designed).
 * Safari is read from its `Version/NN` token, not the iOS number: Safari 26
 * freezes "iPhone OS 18_6".
 */
export function installVariant(ua: string, touchPoints: number, standalone: boolean): InstallVariant | null {
  if (standalone || !isIos(ua, touchPoints)) return null;
  if (/CriOS/.test(ua)) return 'chrome';
  if (/FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|WhatsApp|LinkedInApp|Twitter|MicroMessenger|Gmail/.test(ua)) return 'other';
  const version = /Version\/(\d+)/.exec(ua);
  if (/Safari\//.test(ua) && version) return Number(version[1]) >= 26 ? 'safari26' : 'safari18';
  // An in-app web view (no Safari token) can't add to the Home Screen.
  if (!/Safari\//.test(ua)) return 'other';
  return 'safari26';
}
