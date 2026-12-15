// The fingerprint that sets the runtime version (expo-updates) leaves out
// app.json's `extra`. It holds no native code, and extra.build
// (scripts/build-number.cjs) counts git commits here but is the commit hash on
// EAS, which builds an archive without git history. With it in, the runtime
// version differs between this machine and EAS and the build fails.
const { SourceSkips } = require('@expo/fingerprint');

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: SourceSkips.ExpoConfigExtraSection,
};
