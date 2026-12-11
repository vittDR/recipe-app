// app.json is the app's configuration. This file changes it in three ways.
//
// The build number (scripts/build-number.cjs, as on the web) goes in
// extra.build, shown at the bottom of Us › App settings.
//
// For every build: Xcode's user script sandboxing is off
// (ENABLE_USER_SCRIPT_SANDBOXING, which Expo's template turns on). With it on,
// CocoaPods' "[CP] Copy Pods Resources" phase can't write
// ios/Pods/resources-to-copy-*.txt, and a clean build fails with
// "Sandbox: bash deny file-write-data".
//
// For a build signed with a free Apple ID (Xcode's "Personal Team"), when
// DINEAMITE_FREE_SIGNING=1:
// - no push notifications: a free Apple ID can't sign them;
// - no share extension: it needs an App Group, which may not be available
//   to a free Apple ID either;
// - its own bundle ID (app.dineamite.dev), so it never claims the real one and
//   can sit next to the real app on the same phone.
// Everything else works as in the real app. EAS builds never set the variable.

const { withEntitlementsPlist, withXcodeProject } = require('expo/config-plugins');
const { buildNumber } = require('../scripts/build-number.cjs');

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

module.exports = ({ config: base }) => {
  const config = { ...base, extra: { ...base.extra, build: buildNumber() } };
  if (process.env.DINEAMITE_FREE_SIGNING !== '1') return withoutScriptSandbox(config);
  const name = (p) => (Array.isArray(p) ? p[0] : p);
  return withoutScriptSandbox(withoutPush({
    ...config,
    name: `${config.name} Dev`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.dev` },
    plugins: config.plugins.filter((p) => !['expo-notifications', 'expo-share-intent'].includes(name(p))),
    extra: { ...config.extra, eas: { projectId: config.extra?.eas?.projectId } },
  }));
};
