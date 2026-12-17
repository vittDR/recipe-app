// app.json is the app's configuration. This file changes it in four ways.
//
// Invite links (https://<domain>/join/CODE) open the app on the domains in
// LINK_DOMAINS: iOS universal links and Android App Links, checked against
// public/.well-known/ on each domain. This list is native: changing it needs
// a new build. The domain the app writes into the links is a separate setting,
// EXPO_PUBLIC_WEB_ORIGIN in .env, which an EAS Update can change. To move to a
// new domain, add it here and ship a build first (keep the old one listed),
// then switch EXPO_PUBLIC_WEB_ORIGIN with an update (docs/PRODUCTION.md).
// Don't derive this list from EXPO_PUBLIC_WEB_ORIGIN: the list is part of the
// runtime fingerprint, so an update that changed it would reach no build.
//
// The build number (scripts/build-number.cjs) goes in extra.build, shown at the
// bottom of Us › App settings.
//
// For every build: Xcode's user script sandboxing is off
// (ENABLE_USER_SCRIPT_SANDBOXING, which Expo's template turns on). With it on,
// CocoaPods' "[CP] Copy Pods Resources" phase can't write
// ios/Pods/resources-to-copy-*.txt, and a clean build fails with
// "Sandbox: bash deny file-write-data".
//
// For a build signed with a free Apple ID (Xcode's "Personal Team"), when
// DINEAMITE_FREE_SIGNING=1:
// - no push notifications and no universal links: a free Apple ID can't sign them;
// - no share extension: it needs an App Group, which may not be available
//   to a free Apple ID either;
// - its own bundle ID (app.dineamite.dev), so it never claims the real one and
//   can sit next to the real app on the same phone.
// Everything else works as in the real app. EAS builds never set the variable.

const { withEntitlementsPlist, withXcodeProject } = require('expo/config-plugins');
const { buildNumber } = require('../scripts/build-number.cjs');

const LINK_DOMAINS = ['dineamite.pages.dev'];

const withLinks = (config) => ({
  ...config,
  ios: { ...config.ios, associatedDomains: LINK_DOMAINS.map((d) => `applinks:${d}`) },
  android: {
    ...config.android,
    intentFilters: [{
      action: 'VIEW',
      autoVerify: true,
      data: LINK_DOMAINS.map((host) => ({ scheme: 'https', host, pathPrefix: '/join' })),
      category: ['BROWSABLE', 'DEFAULT'],
    }],
  },
});

const withoutScriptSandbox = (config) => withXcodeProject(config, (c) => {
  const configs = c.modResults.pbxXCBuildConfigurationSection();
  for (const entry of Object.values(configs)) {
    if (entry.buildSettings) entry.buildSettings.ENABLE_USER_SCRIPT_SANDBOXING = 'NO';
  }
  return c;
});

// expo-notifications adds the push entitlement even without its plugin listed.
const withoutPush = (config) => withEntitlementsPlist(config, (c) => {
  delete c.modResults['aps-environment'];
  return c;
});

/**
 * The dev account (scripts/dev-account.sh, mobile/.env.development.local,
 * which Expo loads only in development), for devSignIn: only when not building
 * for production, and never through an EXPO_PUBLIC_ variable, which would be
 * inlined into the bundle.
 */
function devAccount() {
  if (process.env.NODE_ENV === 'production') return undefined;
  const email = process.env.DEV_EMAIL ?? process.env.EXPO_PUBLIC_DEV_EMAIL;
  const password = process.env.DEV_PASSWORD ?? process.env.EXPO_PUBLIC_DEV_PASSWORD;
  return email && password ? { email, password } : undefined;
}

module.exports = ({ config: base }) => {
  const config = withLinks({ ...base, extra: { ...base.extra, build: buildNumber(), devAccount: devAccount() } });
  if (process.env.DINEAMITE_FREE_SIGNING !== '1') return withoutScriptSandbox(config);
  const name = (p) => (Array.isArray(p) ? p[0] : p);
  return withoutScriptSandbox(withoutPush({
    ...config,
    name: `${config.name} Dev`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.dev`, associatedDomains: [] },
    plugins: config.plugins.filter((p) => !['expo-notifications', 'expo-share-intent'].includes(name(p))),
    extra: { ...config.extra, eas: { projectId: config.extra?.eas?.projectId } },
  }));
};
