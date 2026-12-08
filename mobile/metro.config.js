// Metro, set up to share code with the web app (see README.md, "Shared code"):
// - the shared logic (supabase/functions/_shared/logic), the web app's
//   translations and platform-free libs (web/src), and the design tokens are
//   watched and bundled from where they live, not copied;
// - `@platform/*` resolves to this app's versions of the modules those libs
//   take from the platform (Supabase client, data hooks, session, i18n, env);
// - every package resolves from mobile/node_modules, so a file under web/
//   never picks up the web app's own React.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.resolve(__dirname, '..');
const config = getDefaultConfig(__dirname);

config.watchFolders = [
  path.join(root, 'supabase/functions/_shared/logic'),
  path.join(root, 'web/src'),
  path.join(root, 'design'),
];

const aliases = {
  '@/': path.join(__dirname, 'src') + '/',
  '@logic/': path.join(root, 'supabase/functions/_shared/logic') + '/',
  '@web/': path.join(root, 'web/src') + '/',
  '@design/': path.join(root, 'design') + '/',
  '@platform/supabase': path.join(__dirname, 'src/platform/supabase.ts'),
  '@platform/hooks': path.join(__dirname, 'src/platform/hooks.ts'),
  '@platform/session': path.join(__dirname, 'src/platform/session.tsx'),
  '@platform/i18n': path.join(__dirname, 'src/platform/i18n.tsx'),
  '@platform/env': path.join(__dirname, 'src/platform/env.ts'),
};
const anchor = path.join(__dirname, 'package.json');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const [alias, target] of Object.entries(aliases)) {
    if (alias.endsWith('/') ? moduleName.startsWith(alias) : moduleName === alias) {
      const resolved = alias.endsWith('/') ? target + moduleName.slice(alias.length) : target;
      return context.resolveRequest(context, resolved, platform);
    }
  }
  const bare = !moduleName.startsWith('.') && !path.isAbsolute(moduleName);
  if (bare && !context.originModulePath.startsWith(__dirname + path.sep)) {
    return context.resolveRequest({ ...context, originModulePath: anchor }, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
