// app.json is the app's configuration. This file only changes it for a build
// signed with a free Apple ID (Xcode's "Personal Team"), when
// DINEAMITE_FREE_SIGNING=1:
// - no push notifications: a free Apple ID can't sign them;
// - no share extension: it needs an App Group, which may not be available
//   to a free Apple ID either;
// - its own bundle ID (app.dineamite.dev), so it never claims the real one and
//   can sit next to the real app on the same phone.
// Everything else works as in the real app. EAS builds never set the variable.

const { withEntitlementsPlist } = require('expo/config-plugins');

// expo-notifications adds the push entitlement even without its plugin listed.
const withoutPush = (config) => withEntitlementsPlist(config, (c) => {
  delete c.modResults['aps-environment'];
  return c;
});

module.exports = ({ config }) => {
  if (process.env.DINEAMITE_FREE_SIGNING !== '1') return config;
  const name = (p) => (Array.isArray(p) ? p[0] : p);
  return withoutPush({
    ...config,
    name: `${config.name} Dev`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.dev` },
    plugins: config.plugins.filter((p) => !['expo-notifications', 'expo-share-intent'].includes(name(p))),
    extra: { ...config.extra, eas: { projectId: config.extra?.eas?.projectId } },
  });
};
